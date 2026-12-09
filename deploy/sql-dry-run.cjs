// Runs SQL files in order inside ONE transaction and always rolls back.
// Reports the first error with the offending line. Uses DIRECT_URL from .env.
//   node deploy/sql-dry-run.cjs prisma/sql/02_rls.sql prisma/sql/03_module2.sql ...
require("dotenv").config({ quiet: true });
const fs = require("fs");
const { Client } = require("pg");

(async () => {
  const client = new Client({ connectionString: process.env.DIRECT_URL, ssl: { rejectUnauthorized: false } });
  await client.connect();
  await client.query("begin");
  let failed = false;
  for (const file of process.argv.slice(2)) {
    const sql = fs.readFileSync(file, "utf8");
    try {
      await client.query(sql);
      console.log(`ok    ${file}`);
    } catch (e) {
      failed = true;
      const pos = Number(e.position) || 0;
      const line = pos ? sql.slice(0, pos).split("\n").length : "?";
      const text = pos ? sql.split("\n")[line - 1].trim() : "";
      console.log(`FAIL  ${file}:${line}  ${e.message}${text ? `\n      > ${text}` : ""}`);
      break;
    }
  }
  await client.query("rollback");
  await client.end();
  console.log(failed ? "rolled back (errors above)" : "all files ran cleanly (rolled back, nothing applied)");
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error("dry run error:", e.message);
  process.exit(1);
});
