// Restore the shop database from a backup.  STOP THE SERVER FIRST.
// Usage: npm run restore -- backups/db/shop-2027-01-15.db.gz
require("dotenv").config();
const fs = require("fs"), path = require("path"), zlib = require("zlib");
const { pipeline } = require("stream/promises");
const { DatabaseSync } = require("node:sqlite");
const src = process.argv[2];
if (!src || !fs.existsSync(src)) { console.log("Usage: npm run restore -- backups/db/shop-YYYY-MM-DD.db.gz"); process.exit(1); }
const DB = path.resolve(process.env.DB_FILE || path.join(__dirname, "..", "data", "shop.db"));
(async () => {
  const tmp = DB + ".restoring";
  await pipeline(fs.createReadStream(src), zlib.createGunzip(), fs.createWriteStream(tmp));
  let ok = false;
  try { const chk = new DatabaseSync(tmp), r = chk.prepare("PRAGMA integrity_check").get(); chk.close(); ok = !!r && r.integrity_check === "ok"; } catch { ok = false; }
  if (!ok) { fs.rmSync(tmp, { force: true }); throw new Error("That backup file is damaged or is not a database backup. Nothing was changed."); }
  if (fs.existsSync(DB)) { const keep = DB.replace(/\.db$/, "") + `.before-restore-${Date.now()}.db`; fs.copyFileSync(DB, keep); console.log("Current database saved as", keep); }
  for (const x of ["-wal", "-shm"]) fs.rmSync(DB + x, { force: true });
  fs.renameSync(tmp, DB);
  console.log("Restored from", src, "- now start the server again with: npm start");
})().catch(e => { console.error("Restore failed:", e.message); process.exit(1); });
