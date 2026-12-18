require("dotenv").config();
const express = require("express");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const store = require("./db");
const backup = require("./backup");

const PORT = process.env.PORT || 3000;
const IS_PROD = process.env.NODE_ENV === "production";
const KEY_ID = process.env.RAZORPAY_KEY_ID || "";
const KEY_SECRET = process.env.RAZORPAY_KEY_SECRET || "";
const WEBHOOK_SECRET = process.env.RAZORPAY_WEBHOOK_SECRET || "";
const RZP_API = process.env.RAZORPAY_API_BASE || "https://api.razorpay.com";

let SESSION_SECRET = process.env.SESSION_SECRET || "";
if (SESSION_SECRET.length < 16) {
  SESSION_SECRET = crypto.randomBytes(32).toString("hex");
  console.warn("SESSION_SECRET is missing or too short: everyone is logged out whenever the server restarts.");
}

const STATES = ["Andaman and Nicobar Islands","Andhra Pradesh","Arunachal Pradesh","Assam","Bihar","Chandigarh","Chhattisgarh","Dadra and Nagar Haveli and Daman and Diu","Delhi","Goa","Gujarat","Haryana","Himachal Pradesh","Jammu and Kashmir","Jharkhand","Karnataka","Kerala","Ladakh","Lakshadweep","Madhya Pradesh","Maharashtra","Manipur","Meghalaya","Mizoram","Nagaland","Odisha","Puducherry","Punjab","Rajasthan","Sikkim","Tamil Nadu","Telangana","Tripura","Uttar Pradesh","Uttarakhand","West Bengal"];
const s = v => String(v || "").trim();
const hmac = (secret, text) => crypto.createHmac("sha256", secret).update(text).digest("hex");
const safeEqual = (a, b) => {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// ---------- passwords, sessions ----------
const hashPw = pw => { const salt = crypto.randomBytes(16).toString("hex"); return salt + ":" + crypto.scryptSync(pw, salt, 64).toString("hex"); };
const checkPw = (pw, stored) => { const [salt, h] = String(stored).split(":"); return !!(salt && h) && safeEqual(crypto.scryptSync(pw, salt, 64).toString("hex"), h); };
const makeToken = uid => { const body = Buffer.from(JSON.stringify({ uid, exp: Date.now() + 7 * 864e5 })).toString("base64url"); return body + "." + hmac(SESSION_SECRET, body); };
function readToken(t) {
  const [body, sig] = String(t || "").split(".");
  if (!body || !sig || !safeEqual(sig, hmac(SESSION_SECRET, body))) return null;
  try { const p = JSON.parse(Buffer.from(body, "base64url").toString()); return p.exp > Date.now() ? p : null; } catch { return null; }
}
const getCookies = req => { const o = {}; (req.headers.cookie || "").split(";").forEach(c => { const i = c.indexOf("="); if (i > 0) o[c.slice(0, i).trim()] = c.slice(i + 1).trim(); }); return o; };
const setSession = (res, uid) => res.setHeader("Set-Cookie", `sid=${makeToken(uid)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${7 * 86400}${IS_PROD ? "; Secure" : ""}`);
const clearSession = res => res.setHeader("Set-Cookie", "sid=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0");
const pub = u => ({ id: u.id, name: u.name, email: u.email, phone: u.phone, role: u.role });

function auth(req, res, next) {
  const p = readToken(getCookies(req).sid);
  req.user = (p && store.getUserById(p.uid)) || null;
  next();
}
const needUser = (req, res, next) => req.user ? next() : res.status(401).json({ error: "Please log in." });
const needStaff = (req, res, next) => req.user && (req.user.role === "admin" || req.user.role === "staff") ? next() : res.status(req.user ? 403 : 401).json({ error: "Staff only." });
const needAdmin = (req, res, next) => req.user && req.user.role === "admin" ? next() : res.status(req.user ? 403 : 401).json({ error: "Admin only." });

const tries = new Map();   // simple brute-force guard: 5 wrong passwords per 15 minutes
const blocked = k => { const t = tries.get(k); return t && t.n >= 5 && Date.now() - t.t < 9e5; };
const failed = k => { const t = tries.get(k); if (!t || Date.now() - t.t >= 9e5) tries.set(k, { n: 1, t: Date.now() }); else t.n++; };

(function seedAdmin() {
  const e = (process.env.ADMIN_EMAIL || "").trim().toLowerCase(), p = process.env.ADMIN_PASSWORD || "";
  if (store.hasAdmin()) return;                                           // only ONE admin, ever
  if (!e || !p) return console.log("No ADMIN_EMAIL / ADMIN_PASSWORD in .env: no admin account will be created.");
  if (store.getUserByEmail(e)) return console.warn(e + " is already a customer account. Use a different ADMIN_EMAIL.");
  if (p.length < 8) return console.warn("ADMIN_PASSWORD must be at least 8 characters.");
  store.createUser({ id: crypto.randomUUID(), name: "Admin", email: e, phone: "", role: "admin", password: hashPw(p), createdAt: new Date().toISOString() });
  console.log("Admin account created for " + e);
})();

// ---------- razorpay ----------
async function createRazorpayOrder(amountPaise, receipt) {
  const a = Buffer.from(`${KEY_ID}:${KEY_SECRET}`).toString("base64");
  const r = await fetch(`${RZP_API}/v1/orders`, {
    method: "POST", headers: { Authorization: `Basic ${a}`, "Content-Type": "application/json" },
    body: JSON.stringify({ amount: amountPaise, currency: "INR", receipt })
  });
  const j = await r.json();
  if (!r.ok) throw new Error((j.error && j.error.description) || "Razorpay order failed");
  return j;
}

const app = express();
app.set("trust proxy", 1);   // correct client address behind a hosting proxy (used by the login limiter)
app.post("/api/razorpay-webhook", express.raw({ type: "application/json" }), (req, res) => {
  if (!WEBHOOK_SECRET) return res.status(503).end();
  if (!safeEqual(req.get("X-Razorpay-Signature") || "", hmac(WEBHOOK_SECRET, req.body.toString("utf8")))) return res.status(400).end();
  try {
    const ev = JSON.parse(req.body.toString("utf8"));
    if (ev.event === "payment.captured" || ev.event === "order.paid") { const p = ev.payload.payment.entity; store.markPaid(p.order_id, p.id); }
  } catch (e) { /* ignore */ }
  res.json({ ok: true });
});

// Add a product with a photo (photo arrives as a small base64 WebP/PNG made in the admin page)
app.post("/api/admin/products", express.json({ limit: "4mb" }), auth, needAdmin, (req, res) => {
  const b = req.body || {};
  const name = s(b.name), tag = s(b.tag), badge = s(b.badge), price = parseInt(b.price, 10), mrp = parseInt(b.mrp, 10);
  if (name.length < 2 || name.length > 80) return res.status(400).json({ error: "Enter the product name (2 to 80 characters)." });
  if (tag.length > 120 || badge.length > 20) return res.status(400).json({ error: "Description is too long (max 120) or badge too long (max 20)." });
  if (!(price > 0 && price <= 100000 && mrp >= price && mrp <= 100000)) return res.status(400).json({ error: "Enter valid prices (MRP must be at least the price)." });
  if (!["6m", "all"].includes(b.age)) return res.status(400).json({ error: "Choose who the product is for." });
  const m = /^data:image\/(webp|png);base64,([A-Za-z0-9+\/=]+)$/.exec(String(b.image || ""));
  if (!m) return res.status(400).json({ error: "Please choose a product photo." });
  const buf = Buffer.from(m[2], "base64");
  const okWebp = m[1] === "webp" && buf.length > 12 && buf.toString("latin1", 0, 4) === "RIFF" && buf.toString("latin1", 8, 12) === "WEBP";
  const okPng = m[1] === "png" && buf.length > 8 && buf.subarray(0, 8).toString("hex") === "89504e470d0a1a0a";
  if (!(okWebp || okPng) || buf.length > 1.5e6) return res.status(400).json({ error: "The photo is not a valid image or is too large." });
  const file = "p" + Date.now().toString(36) + "." + m[1];
  fs.writeFileSync(path.join(__dirname, "public", "images", file), buf);
  const id = store.addProduct({ name, age: b.age, tag, mrp, price, bg: /^#[0-9a-f]{6}$/i.test(b.bg) ? b.bg : "#ffe9c2", img: file, badge });
  res.json({ ok: true, id });
});

app.use(express.json({ limit: "50kb" }));
app.use(auth);
app.use(express.static(path.join(__dirname, "public")));

// ---------- accounts ----------
app.post("/api/auth/signup", (req, res) => {
  const b = req.body || {}, email = s(b.email).toLowerCase(), phone = s(b.phone).replace(/\D/g, "").slice(-10), pw = String(b.password || "");
  if (s(b.name).length < 2) return res.status(400).json({ error: "Please enter your name." });
  if (!EMAIL.test(email)) return res.status(400).json({ error: "Enter a valid email address." });
  if (!/^[6-9]\d{9}$/.test(phone)) return res.status(400).json({ error: "Enter a valid 10-digit mobile number." });
  if (pw.length < 8 || pw.length > 100) return res.status(400).json({ error: "Password must be 8 to 100 characters." });
  const u = { id: crypto.randomUUID(), name: s(b.name), email, phone, role: "user", password: hashPw(pw), createdAt: new Date().toISOString() };
  if (!store.createUser(u)) return res.status(409).json({ error: "An account with this email already exists. Please log in." });
  setSession(res, u.id); res.json({ user: pub(u) });
});
app.post("/api/auth/login", (req, res) => {
  const email = s(req.body && req.body.email).toLowerCase(), pw = String((req.body && req.body.password) || ""), key = req.ip + "|" + email;
  if (blocked(key)) return res.status(429).json({ error: "Too many wrong attempts. Please try again in 15 minutes." });
  const u = store.getUserByEmail(email);
  if (!u || !checkPw(pw, u.password)) { failed(key); return res.status(401).json({ error: "Wrong email or password." }); }
  tries.delete(key); setSession(res, u.id); res.json({ user: pub(u) });
});
app.post("/api/auth/logout", (req, res) => { clearSession(res); res.json({ ok: true }); });
app.get("/api/auth/me", (req, res) => res.json({ user: req.user ? pub(req.user) : null }));

// ---------- shop ----------
app.get("/api/settings", (req, res) => res.json(store.getSettings()));
app.put("/api/admin/settings", needAdmin, (req, res) => {
  const b = req.body || {}, ka = parseInt(b.shippingKarnataka, 10), ot = parseInt(b.shippingOther, 10), f = parseInt(b.freeAbove || 0, 10);
  if (!(ka >= 0 && ka <= 5000)) return res.status(400).json({ error: "Shipping within Karnataka must be between 0 and 5000." });
  if (!(ot >= 0 && ot <= 5000)) return res.status(400).json({ error: "Shipping outside Karnataka must be between 0 and 5000." });
  if (!(f >= 0 && f <= 100000)) return res.status(400).json({ error: "Free-shipping amount must be between 0 and 100000." });
  const settings = { shippingKarnataka: ka, shippingOther: ot, freeAbove: f }; store.saveSettings(settings); res.json({ ok: true, settings });
});
app.get("/api/products", (req, res) => res.json(store.listProducts(true)));

app.post("/api/orders", needUser, async (req, res) => {
  const b = req.body || {};
  const products = store.listProducts(true);
  const online = s(b.payment) === "Online";
  if (s(b.name).length < 2) return res.status(400).json({ error: "Please enter your name." });
  if (!/^[6-9]\d{9}$/.test(s(b.phone).replace(/\D/g, "").slice(-10))) return res.status(400).json({ error: "Enter a valid 10-digit mobile number." });
  if (s(b.address).length < 8) return res.status(400).json({ error: "Please enter your full address." });
  if (!/^\d{6}$/.test(s(b.pincode))) return res.status(400).json({ error: "Pincode should be 6 digits." });
  const state = s(b.state);
  if (!STATES.includes(state)) return res.status(400).json({ error: "Please select your state." });
  const pin = parseInt(s(b.pincode), 10), inKA = pin >= 560000 && pin <= 591999;   // Karnataka pincodes
  if (state === "Karnataka" && !inKA) return res.status(400).json({ error: "This pincode is not in Karnataka. Please select the correct state." });
  if (state !== "Karnataka" && inKA) return res.status(400).json({ error: "This pincode is in Karnataka. Please select Karnataka as the state." });
  if (!Array.isArray(b.items) || !b.items.length) return res.status(400).json({ error: "Your cart is empty." });
  if (online && (!KEY_ID || !KEY_SECRET)) return res.status(503).json({ error: "Online payment is not set up yet. Please choose Cash on delivery." });

  let subtotal = 0; const items = [];
  for (const it of b.items) {
    const p = products.find(x => x.id === Number(it.id));
    const q = Math.min(50, Math.max(1, parseInt(it.q, 10) || 0));
    if (!p) return res.status(400).json({ error: "A product in your cart is no longer available." });
    items.push({ id: p.id, name: p.name, price: p.price, qty: q }); subtotal += p.price * q;
  }
  const cfg = store.getSettings(), shipping = cfg.freeAbove && subtotal >= cfg.freeAbove ? 0 : (state === "Karnataka" ? cfg.shippingKarnataka : cfg.shippingOther), total = subtotal + shipping;
  const id = store.createOrder({
    userId: req.user.id, customer: { name: s(b.name), phone: s(b.phone), email: s(b.email), address: s(b.address), state, pincode: s(b.pincode) },
    payment: online ? "Online (Razorpay)" : "Cash on delivery", items, subtotal, shipping, total
  });
  let razorpay = null;
  if (online) {
    try { const ro = await createRazorpayOrder(total * 100, id); store.setRazorpayOrder(id, ro.id); razorpay = { keyId: KEY_ID, orderId: ro.id, amount: ro.amount }; }
    catch (e) { console.error("Razorpay:", e.message); store.deleteOrder(id); return res.status(502).json({ error: "Could not start the payment. Please try again." }); }
  }
  res.json({ id, total, razorpay });
});

app.post("/api/payments/verify", needUser, (req, res) => {
  const { orderId, razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body || {};
  const order = store.getOrder(String(orderId || ""));
  if (!order || order.userId !== req.user.id || !razorpay_order_id || order.razorpayOrderId !== razorpay_order_id)
    return res.status(400).json({ error: "Order not found." });
  if (!safeEqual(razorpay_signature || "", hmac(KEY_SECRET, `${razorpay_order_id}|${razorpay_payment_id}`)))
    return res.status(400).json({ error: "Payment could not be verified." });
  store.markPaid(razorpay_order_id, razorpay_payment_id); res.json({ ok: true });
});

app.get("/api/my-orders", needUser, (req, res) => {
  res.json(store.ordersForUser(req.user.id).map(o => ({ id: o.id, createdAt: o.createdAt, items: o.items, total: o.total, status: o.status, paymentStatus: o.paymentStatus, payment: o.payment })));
});

// ---------- admin: orders ----------
const STATUSES = ["new", "confirmed", "shipped", "delivered", "cancelled"], PAY = ["pending", "paid"];
const isOnline = o => /online/i.test(o.payment || "");
const istStart = d => new Date(`${d}T00:00:00+05:30`).toISOString();
function orderFilters(qs) {
  const f = { status: STATUSES.includes(qs.status) ? qs.status : "all", pay: PAY.includes(qs.pay) ? qs.pay : "all", q: s(qs.q).slice(0, 60) };
  const D = /^\d{4}-\d{2}-\d{2}$/;
  if (D.test(qs.from || "")) f.from = istStart(qs.from);
  if (D.test(qs.to || "")) f.to = istStart(new Date(Date.parse(qs.to) + 864e5).toISOString().slice(0, 10));   // "to" day is included
  return f;
}
app.get("/api/admin/orders", needStaff, (req, res) => {
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 50)), offset = Math.max(0, parseInt(req.query.offset, 10) || 0);
  res.json(store.listOrders({ ...orderFilters(req.query), limit, offset }));
});
app.get("/api/admin/stats", needStaff, (req, res) => res.json(store.stats()));

// Excel-friendly CSV of orders for the accountant (admin only). Optional ?from=YYYY-MM-DD&to=YYYY-MM-DD&status=&pay=
const cell = v => { if (typeof v === "number") return String(v); let t = String(v == null ? "" : v).replace(/\r?\n/g, " "); if (/^[=+\-@\t]/.test(t)) t = "'" + t; return '"' + t.replace(/"/g, '""') + '"'; };
const ist = iso => iso ? new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", hour12: false }) : "";
app.get("/api/admin/orders.csv", needAdmin, (req, res) => {
  const f = { ...orderFilters(req.query), asc: true, noTotal: true, limit: 1000 };
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="satwik-orders-${new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" })}.csv"`);
  res.write("\uFEFF" + ["Order ID", "Date (IST)", "Customer", "Phone", "Email", "Address", "State", "Pincode", "Items", "Subtotal", "Shipping", "Total", "Payment method", "Payment status", "Order status", "Razorpay payment ID"].map(cell).join(",") + "\r\n");
  for (let offset = 0; ; offset += 1000) {
    const { orders } = store.listOrders({ ...f, offset });
    for (const o of orders) res.write([o.id, ist(o.createdAt), o.customer.name, o.customer.phone, o.customer.email, o.customer.address, o.customer.state, o.customer.pincode,
      o.items.map(i => `${i.qty} x ${i.name}`).join("; "), o.subtotal, o.shipping, o.total, o.payment, o.paymentStatus, o.status, o.paymentId || ""].map(cell).join(",") + "\r\n");
    if (orders.length < 1000) break;
  }
  res.end();
});

app.patch("/api/admin/orders/:id", needStaff, (req, res) => {
  const b = req.body || {}, o = store.getOrder(req.params.id);
  if (!o) return res.status(404).json({ error: "Order not found." });
  let status = o.status, pay = o.paymentStatus, paidAt = o.paidAt || null;
  if (b.paymentStatus !== undefined) {
    if (!PAY.includes(b.paymentStatus)) return res.status(400).json({ error: "Invalid payment status." });
    pay = b.paymentStatus; paidAt = pay === "paid" ? (paidAt || new Date().toISOString()) : null;
  }
  if (b.status !== undefined) {
    if (!STATUSES.includes(b.status)) return res.status(400).json({ error: "Invalid status." });
    if (isOnline(o) && pay !== "paid" && ["confirmed", "shipped", "delivered"].includes(b.status))
      return res.status(400).json({ error: "Payment not received yet for this online order. Mark it as Paid first if you have checked Razorpay." });
    status = b.status;
    if (status === "delivered" && !isOnline(o) && pay !== "paid") { pay = "paid"; paidAt = new Date().toISOString(); }  // cash collected on delivery
  }
  store.updateOrder(o.id, status, pay, paidAt);
  res.json({ ok: true, order: { status, paymentStatus: pay } });
});

// ---------- admin: workers (staff) ----------
const workerView = u => ({ id: u.id, name: u.name, email: u.email, createdAt: u.createdAt });
app.get("/api/admin/workers", needAdmin, (req, res) => res.json(store.listStaff().map(workerView)));
app.post("/api/admin/workers", needAdmin, (req, res) => {
  const b = req.body || {}, email = s(b.email).toLowerCase(), pw = String(b.password || "");
  if (s(b.name).length < 2) return res.status(400).json({ error: "Please enter the worker's name." });
  if (!EMAIL.test(email)) return res.status(400).json({ error: "Enter a valid email address." });
  if (pw.length < 8 || pw.length > 100) return res.status(400).json({ error: "Password must be 8 to 100 characters." });
  if (!store.createUser({ id: crypto.randomUUID(), name: s(b.name), email, phone: "", role: "staff", password: hashPw(pw), createdAt: new Date().toISOString() }))
    return res.status(409).json({ error: "This email already has an account." });
  res.json({ ok: true });
});
app.delete("/api/admin/workers/:id", needAdmin, (req, res) => store.deleteStaff(req.params.id) ? res.json({ ok: true }) : res.status(404).json({ error: "Worker not found." }));
app.put("/api/admin/workers/:id/password", needAdmin, (req, res) => {
  const pw = String((req.body && req.body.password) || "");
  if (pw.length < 8 || pw.length > 100) return res.status(400).json({ error: "Password must be 8 to 100 characters." });
  store.setStaffPassword(req.params.id, hashPw(pw)) ? res.json({ ok: true }) : res.status(404).json({ error: "Worker not found." });
});

// ---------- admin: products ----------
app.get("/api/admin/products", needAdmin, (req, res) => res.json(store.listProducts(false)));
app.put("/api/admin/products/:id", needAdmin, (req, res) => {
  const price = parseInt(req.body.price, 10), mrp = parseInt(req.body.mrp, 10);
  if (!store.getProduct(Number(req.params.id))) return res.status(404).json({ error: "Product not found." });
  if (!(price > 0 && price <= 100000 && mrp >= price && mrp <= 100000)) return res.status(400).json({ error: "Enter valid prices (MRP must be at least the price)." });
  store.updateProduct(Number(req.params.id), { price, mrp, active: req.body.active !== false }); res.json({ ok: true });
});
app.delete("/api/admin/products/:id", needAdmin, (req, res) => {
  const p = store.deleteProduct(Number(req.params.id));
  if (!p) return res.status(404).json({ error: "Product not found." });
  if (/^p[0-9a-z]+\.(png|webp)$/.test(p.img || "")) fs.rm(path.join(__dirname, "public", "images", p.img), () => {});   // only photos uploaded from the admin page
  res.json({ ok: true });
});

// ---------- admin: backups ----------
app.get("/api/admin/backup", needAdmin, (req, res) => res.json(backup.status()));
app.post("/api/admin/backup", needAdmin, async (req, res) => {
  try { res.json(await backup.run()); } catch (e) { console.error("Backup:", e.message); res.status(500).json({ error: "Backup failed: " + e.message }); }
});

app.listen(PORT, () => {
  console.log(`Satwik shop running at http://localhost:${PORT}`);
  console.log(`Database: ${store.DB_FILE}`);
  if (!KEY_ID || !KEY_SECRET) console.log("Razorpay keys not set: online payment is off (see .env.example)");
  backup.startScheduler();
});