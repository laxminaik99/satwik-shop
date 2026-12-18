// SQLite database for the Satwik shop (uses Node's built-in sqlite, no extra package).
const fs = require("fs"), path = require("path");
const { DatabaseSync } = require("node:sqlite");

const DATA_DIR = path.join(__dirname, "data");
const DB_FILE = path.resolve(process.env.DB_FILE || path.join(DATA_DIR, "shop.db"));
fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });
const db = new DatabaseSync(DB_FILE);
// WAL + FULL sync: safe against crashes and power cuts, and readers (backups) never block writers
db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
db.exec(`
CREATE TABLE IF NOT EXISTS users(
  id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE, phone TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL DEFAULT 'user' CHECK(role IN ('user','staff','admin')), password TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS products(
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, age TEXT NOT NULL DEFAULT '6m', tag TEXT NOT NULL DEFAULT '',
  mrp INTEGER NOT NULL, price INTEGER NOT NULL, bg TEXT NOT NULL DEFAULT '#ffe9c2', img TEXT NOT NULL DEFAULT '',
  badge TEXT NOT NULL DEFAULT '', rating TEXT NOT NULL DEFAULT '', active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS orders(
  id TEXT PRIMARY KEY, num INTEGER, user_id TEXT, created_at TEXT NOT NULL,
  cust_name TEXT, cust_phone TEXT, cust_email TEXT, address TEXT, state TEXT, pincode TEXT,
  payment TEXT NOT NULL, subtotal INTEGER NOT NULL, shipping INTEGER NOT NULL, total INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'new', payment_status TEXT NOT NULL DEFAULT 'pending',
  razorpay_order_id TEXT, payment_id TEXT, paid_at TEXT);
CREATE TABLE IF NOT EXISTS order_items(
  id INTEGER PRIMARY KEY AUTOINCREMENT, order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id INTEGER, name TEXT NOT NULL, price INTEGER NOT NULL, qty INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS meta(key TEXT PRIMARY KEY, value TEXT);
CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_orders_created ON orders(created_at);
CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status, payment_status);
CREATE INDEX IF NOT EXISTS idx_orders_rzp ON orders(razorpay_order_id);
CREATE INDEX IF NOT EXISTS idx_items_order ON order_items(order_id);
`);

const cache = new Map();
const q = sql => { let s = cache.get(sql); if (!s) { s = db.prepare(sql); cache.set(sql, s); } return s; };
const tx = fn => { db.exec("BEGIN IMMEDIATE"); try { const r = fn(); db.exec("COMMIT"); return r; } catch (e) { try { db.exec("ROLLBACK"); } catch {} throw e; } };
const nn = v => (v === undefined ? null : v);

// ---------- mappers (same shapes the pages already use) ----------
const toUser = r => r && { id: r.id, name: r.name, email: r.email, phone: r.phone, role: r.role, password: r.password, createdAt: r.created_at };
const toProduct = r => r && { id: r.id, name: r.name, age: r.age, tag: r.tag, mrp: r.mrp, price: r.price, bg: r.bg, img: r.img, badge: r.badge, r: r.rating, active: !!r.active };
function withItems(rows) {
  const items = new Map();
  for (let i = 0; i < rows.length; i += 400) {
    const ids = rows.slice(i, i + 400).map(r => r.id);
    for (const it of db.prepare(`SELECT * FROM order_items WHERE order_id IN (${ids.map(() => "?").join(",")}) ORDER BY id`).all(...ids)) {
      if (!items.has(it.order_id)) items.set(it.order_id, []);
      items.get(it.order_id).push({ id: it.product_id, name: it.name, price: it.price, qty: it.qty });
    }
  }
  return rows.map(r => ({
    id: r.id, userId: r.user_id, createdAt: r.created_at,
    customer: { name: r.cust_name, phone: r.cust_phone, email: r.cust_email, address: r.address, state: r.state, pincode: r.pincode },
    payment: r.payment, items: items.get(r.id) || [], subtotal: r.subtotal, shipping: r.shipping, total: r.total,
    status: r.status, paymentStatus: r.payment_status,
    razorpayOrderId: r.razorpay_order_id || undefined, paymentId: r.payment_id || undefined, paidAt: r.paid_at || undefined
  }));
}

// ---------- users ----------
const getUserById = id => toUser(q("SELECT * FROM users WHERE id = ?").get(id));
const getUserByEmail = e => toUser(q("SELECT * FROM users WHERE email = ?").get(e));
const hasAdmin = () => !!q("SELECT 1 AS x FROM users WHERE role = 'admin' LIMIT 1").get();
function createUser(u) {   // returns false if the email already exists
  try { q("INSERT INTO users(id,name,email,phone,role,password,created_at) VALUES(?,?,?,?,?,?,?)").run(u.id, u.name, u.email, u.phone || "", u.role, u.password, u.createdAt); return true; }
  catch (e) { if (/UNIQUE/i.test(String(e.message))) return false; throw e; }
}
const listStaff = () => q("SELECT * FROM users WHERE role = 'staff' ORDER BY created_at").all().map(toUser);
const deleteStaff = id => q("DELETE FROM users WHERE id = ? AND role = 'staff'").run(id).changes > 0;
const setStaffPassword = (id, hash) => q("UPDATE users SET password = ? WHERE id = ? AND role = 'staff'").run(hash, id).changes > 0;

// ---------- products ----------
const listProducts = onlyActive => q(`SELECT * FROM products ${onlyActive ? "WHERE active = 1" : ""} ORDER BY id`).all().map(toProduct);
const getProduct = id => toProduct(q("SELECT * FROM products WHERE id = ?").get(id));
const addProduct = p => Number(q("INSERT INTO products(name,age,tag,mrp,price,bg,img,badge,rating,active) VALUES(?,?,?,?,?,?,?,?,?,1)").run(p.name, p.age, p.tag, p.mrp, p.price, p.bg, p.img, p.badge, p.r || "").lastInsertRowid);
const updateProduct = (id, p) => q("UPDATE products SET price = ?, mrp = ?, active = ? WHERE id = ?").run(p.price, p.mrp, p.active ? 1 : 0, id).changes > 0;
function deleteProduct(id) { const p = getProduct(id); if (!p) return null; q("DELETE FROM products WHERE id = ?").run(id); return p; }

// ---------- settings ----------
function getSettings() {
  const m = {}; for (const r of q("SELECT key, value FROM settings").all()) m[r.key] = parseInt(r.value, 10);
  const n = (v, d) => Number.isInteger(v) && v >= 0 ? v : d;
  return { shippingKarnataka: n(m.shippingKarnataka, 35), shippingOther: n(m.shippingOther, 45), freeAbove: n(m.freeAbove, 0) };
}
function saveSettings(s) { tx(() => { for (const k of Object.keys(s)) q("INSERT OR REPLACE INTO settings(key,value) VALUES(?,?)").run(k, String(s[k])); }); }

// ---------- orders ----------
function createOrder(o) {   // order numbers count up: SF100001, SF100002 ... (never repeat)
  return tx(() => {
    let n = q("SELECT COALESCE(MAX(num), 100000) + 1 AS n FROM orders").get().n;
    while (q("SELECT 1 AS x FROM orders WHERE id = ?").get("SF" + n)) n++;
    const id = "SF" + n, c = o.customer;
    q(`INSERT INTO orders(id,num,user_id,created_at,cust_name,cust_phone,cust_email,address,state,pincode,payment,subtotal,shipping,total,status,payment_status)
       VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?, 'new', 'pending')`)
      .run(id, n, o.userId, new Date().toISOString(), c.name, c.phone, c.email, c.address, c.state, c.pincode, o.payment, o.subtotal, o.shipping, o.total);
    for (const i of o.items) q("INSERT INTO order_items(order_id,product_id,name,price,qty) VALUES(?,?,?,?,?)").run(id, i.id, i.name, i.price, i.qty);
    return id;
  });
}
const getOrder = id => { const r = q("SELECT * FROM orders WHERE id = ?").get(id); return r ? withItems([r])[0] : null; };
const setRazorpayOrder = (id, rz) => q("UPDATE orders SET razorpay_order_id = ? WHERE id = ?").run(rz, id);
const deleteOrder = id => q("DELETE FROM orders WHERE id = ?").run(id);
function markPaid(rzOrderId, paymentId) {
  const r = q("SELECT * FROM orders WHERE razorpay_order_id = ?").get(rzOrderId);
  if (!r) return null;
  if (r.payment_status !== "paid") q("UPDATE orders SET payment_status = 'paid', payment_id = ?, paid_at = ? WHERE id = ?").run(paymentId, new Date().toISOString(), r.id);
  return r.id;
}
const updateOrder = (id, status, paymentStatus, paidAt) => q("UPDATE orders SET status = ?, payment_status = ?, paid_at = ? WHERE id = ?").run(status, paymentStatus, nn(paidAt), id);
const ordersForUser = (uid, limit = 100) => withItems(q("SELECT * FROM orders WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT ?").all(uid, limit));

function where(f) {
  const w = [], p = [];
  if (f.status && f.status !== "all") { w.push("status = ?"); p.push(f.status); }
  if (f.pay && f.pay !== "all") { w.push("payment_status = ?"); p.push(f.pay); }
  if (f.from) { w.push("created_at >= ?"); p.push(f.from); }
  if (f.to) { w.push("created_at < ?"); p.push(f.to); }
  if (f.q) { const like = "%" + String(f.q).replace(/[\\%_]/g, "\\$&") + "%"; w.push("(id LIKE ? ESCAPE '\\' OR cust_name LIKE ? ESCAPE '\\' OR cust_phone LIKE ? ESCAPE '\\')"); p.push(like, like, like); }
  return { sql: w.length ? " WHERE " + w.join(" AND ") : "", p };
}
function listOrders(f) {   // pages of orders, newest first (or oldest first with asc)
  const { sql, p } = where(f), dir = f.asc ? "ASC" : "DESC";
  const rows = db.prepare(`SELECT * FROM orders${sql} ORDER BY created_at ${dir}, id ${dir} LIMIT ? OFFSET ?`).all(...p, f.limit || 50, f.offset || 0);
  const total = f.noTotal ? undefined : db.prepare(`SELECT COUNT(*) AS n FROM orders${sql}`).get(...p).n;
  return { orders: withItems(rows), total };
}
function stats() {
  const r = q(`SELECT COUNT(*) AS total,
    COALESCE(SUM(CASE WHEN status = 'new' AND (payment NOT LIKE '%online%' OR payment_status = 'paid') THEN 1 ELSE 0 END), 0) AS toConfirm,
    COALESCE(SUM(CASE WHEN payment LIKE '%online%' AND payment_status != 'paid' AND status != 'cancelled' THEN 1 ELSE 0 END), 0) AS awaiting,
    COALESCE(SUM(CASE WHEN payment_status = 'paid' AND status != 'cancelled' THEN total ELSE 0 END), 0) AS received FROM orders`).get();
  return { total: r.total, toConfirm: r.toConfirm, awaiting: r.awaiting, received: r.received };
}

// ---------- one-time import of the old JSON files ----------
function importJsonOnce() {
  if (q("SELECT value FROM meta WHERE key = 'json_imported'").get()) return;
  const rd = f => { try { return JSON.parse(fs.readFileSync(path.join(DATA_DIR, f), "utf8")); } catch { return null; } };
  const users = rd("users.json") || [], products = rd("products.json") || [], orders = rd("orders.json") || [], st = rd("settings.json");
  tx(() => {
    for (const u of users) q("INSERT OR IGNORE INTO users(id,name,email,phone,role,password,created_at) VALUES(?,?,?,?,?,?,?)")
      .run(u.id, u.name, String(u.email).toLowerCase(), u.phone || "", u.role || "user", u.password, u.createdAt || new Date().toISOString());
    for (const p of products) q("INSERT OR IGNORE INTO products(id,name,age,tag,mrp,price,bg,img,badge,rating,active) VALUES(?,?,?,?,?,?,?,?,?,?,?)")
      .run(p.id, p.name, p.age || "6m", p.tag || "", p.mrp, p.price, p.bg || "#ffe9c2", p.img || "", p.badge || "", p.r || "", p.active === false ? 0 : 1);
    for (const o of orders) {
      let status = o.status, pay = o.paymentStatus; const online = /online/i.test(o.payment || "");
      if (!pay) {   // very old orders had one mixed status
        if (status === "awaiting_payment") { status = "new"; pay = "pending"; }
        else if (status === "paid") { status = "new"; pay = "paid"; }
        else if (status === "new") pay = "pending";
        else pay = (o.paymentId || (!online && status === "delivered")) ? "paid" : "pending";
      }
      const c = o.customer || {};
      q(`INSERT OR IGNORE INTO orders(id,num,user_id,created_at,cust_name,cust_phone,cust_email,address,state,pincode,payment,subtotal,shipping,total,status,payment_status,razorpay_order_id,payment_id,paid_at)
         VALUES(?,NULL,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
        .run(o.id, nn(o.userId), o.createdAt, nn(c.name), nn(c.phone), nn(c.email), nn(c.address), nn(c.state), nn(c.pincode), o.payment || "", o.subtotal || 0, o.shipping || 0, o.total || 0, status, pay, nn(o.razorpayOrderId), nn(o.paymentId), nn(o.paidAt));
      for (const i of o.items || []) q("INSERT INTO order_items(order_id,product_id,name,price,qty) VALUES(?,?,?,?,?)").run(o.id, nn(i.id), i.name, i.price, i.qty);
    }
    if (st) for (const k of ["shippingKarnataka", "shippingOther", "freeAbove"]) if (Number.isInteger(st[k])) q("INSERT OR REPLACE INTO settings(key,value) VALUES(?,?)").run(k, String(st[k]));
    q("INSERT INTO meta(key,value) VALUES('json_imported', ?)").run(new Date().toISOString());
  });
  console.log(`Imported old JSON data into SQLite: ${users.length} users, ${products.length} products, ${orders.length} orders.`);
}
importJsonOnce();

module.exports = { db, DB_FILE, tx, getUserById, getUserByEmail, hasAdmin, createUser, listStaff, deleteStaff, setStaffPassword,
  listProducts, getProduct, addProduct, updateProduct, deleteProduct, getSettings, saveSettings,
  createOrder, getOrder, setRazorpayOrder, deleteOrder, markPaid, updateOrder, ordersForUser, listOrders, stats };
