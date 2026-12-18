require("dotenv").config();
require("../backup").run().then(s => { console.log("Backup saved:", s.last.name, `(${s.last.size} bytes) in ${s.dir}`); process.exit(0); })
  .catch(e => { console.error("Backup failed:", e.message); process.exit(1); });
