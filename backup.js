// Daily backups of the SQLite database (+ product photos). Used by the server and by `npm run backup`.
const fs = require("fs"), path = require("path"), zlib = require("zlib");
const { pipeline } = require("stream/promises");
const { DatabaseSync } = require("node:sqlite");
const store = require("./db");

const ROOT = path.resolve(process.env.BACKUP_DIR || path.join(__dirname, "backups"));
const COPY = process.env.BACKUP_COPY_DIR ? path.resolve(process.env.BACKUP_COPY_DIR) : "";   // second place, e.g. a Dropbox folder
const KEEP = Math.max(7, parseInt(process.env.BACKUP_KEEP_DAYS, 10) || 30);
const HOUR = Math.min(23, Math.max(0, parseInt(process.env.BACKUP_HOUR || "2", 10) || 0));
const IMAGES = path.join(__dirname, "public", "images");
const istDay = (d = new Date()) => d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
const istHour = () => parseInt(new Date().toLocaleString("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", hour12: false }), 10) % 24;
const fileFor = (dir, day) => path.join(dir, "db", `shop-${day}.db.gz`);

function mirrorImages(dest) {   // photos never change once saved, so only copy new ones
  fs.mkdirSync(dest, { recursive: true });
  for (const f of fs.readdirSync(IMAGES)) if (!fs.existsSync(path.join(dest, f))) fs.copyFileSync(path.join(IMAGES, f), path.join(dest, f));
}
function prune(dbDir) {   // keep the last KEEP days, plus the 1st of every month forever
  if (!fs.existsSync(dbDir)) return;
  const today = Date.parse(istDay());
  for (const f of fs.readdirSync(dbDir)) {
    const m = /^shop-(\d{4}-\d{2}-\d{2})\.db\.gz$/.exec(f);
    if (m && m[1].slice(8) !== "01" && (today - Date.parse(m[1])) / 864e5 > KEEP) fs.rmSync(path.join(dbDir, f), { force: true });
  }
}
function status() {
  const dir = path.join(ROOT, "db");
  const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => /^shop-.*\.db\.gz$/.test(f)).sort() : [];
  const last = files.length ? files[files.length - 1] : null;
  const st = last && fs.statSync(path.join(dir, last));
  return { last: last ? { name: last, time: st.mtime.toISOString(), size: st.size } : null, count: files.length,
    dir: ROOT, copyDir: COPY || null, keepDays: KEEP, hour: HOUR, auto: process.env.AUTO_BACKUP !== "false" };
}
async function run() {
  const day = istDay(), dir = path.join(ROOT, "db"); fs.mkdirSync(dir, { recursive: true });
  const tmp = path.join(dir, `.tmp-${day}.db`), out = fileFor(ROOT, day);
  fs.rmSync(tmp, { force: true });
  store.db.exec(`VACUUM INTO '${tmp.replace(/'/g, "''")}'`);              // a consistent snapshot, safe while the shop is running
  const chk = new DatabaseSync(tmp), r = chk.prepare("PRAGMA integrity_check").get(); chk.close();
  if (!r || r.integrity_check !== "ok") { fs.rmSync(tmp, { force: true }); throw new Error("Backup failed the integrity check"); }
  await pipeline(fs.createReadStream(tmp), zlib.createGzip({ level: 9 }), fs.createWriteStream(out + ".part"));
  fs.renameSync(out + ".part", out); fs.rmSync(tmp, { force: true });
  mirrorImages(path.join(ROOT, "images")); prune(dir);
  if (COPY) {
    try { fs.mkdirSync(path.join(COPY, "db"), { recursive: true }); fs.copyFileSync(out, fileFor(COPY, day)); mirrorImages(path.join(COPY, "images")); prune(path.join(COPY, "db")); }
    catch (e) { console.error("Could not copy the backup to BACKUP_COPY_DIR:", e.message); }
  }
  return status();
}
function startScheduler() {
  if (process.env.AUTO_BACKUP === "false") return console.log("Automatic backup is OFF (AUTO_BACKUP=false). Use: npm run backup");
  let busy = false;
  const tick = async () => {
    const day = istDay();
    if (busy || istHour() < HOUR) return;
    if (fs.existsSync(fileFor(ROOT, day)) && (!COPY || fs.existsSync(fileFor(COPY, day)))) return;
    busy = true;
    try { await run(); console.log("Daily backup saved."); } catch (e) { console.error("Backup failed:", e.message); } finally { busy = false; }
  };
  setTimeout(tick, 20000); setInterval(tick, 10 * 60 * 1000);
  console.log(`Automatic daily backup after ${String(HOUR).padStart(2, "0")}:00 IST into ${ROOT}${COPY ? " and a copy to " + COPY : " (set BACKUP_COPY_DIR for a second copy)"}`);
}
module.exports = { run, status, startScheduler };
