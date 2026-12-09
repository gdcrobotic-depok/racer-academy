// Reads every public table as `authenticated` with the claims of the given user
// (same as withRLS) and reports any table that errors. Read-only; rolls back.
//   node deploy/rls-smoke.cjs admin@example.com
require("dotenv").config({ quiet: true });
const { Client } = require("pg");

(async () => {
  const c = new Client({ connectionString: process.env.DIRECT_URL, ssl: { rejectUnauthorized: false } });
  await c.connect();
  const email = (process.argv[2] || "").toLowerCase();
  const u = await c.query("select id from auth.users where lower(email) = $1", [email]);
  if (!u.rows.length) throw new Error("no auth user with that email");
  const claims = JSON.stringify({ sub: u.rows[0].id, role: "authenticated", email });
  const tables = (
    await c.query("select tablename from pg_tables where schemaname = 'public' and tablename <> '_prisma_migrations' order by 1")
  ).rows.map((r) => r.tablename);
  // teacher_profiles is read column-by-column in the app.
  const cols = { teacher_profiles: "id, employee_code" };

  const failed = [];
  let ok = 0;
  for (const t of [...tables, "v_ledger_lines"]) {
    await c.query("begin");
    try {
      await c.query("select set_config('request.jwt.claims', $1, true)", [claims]);
      await c.query("set local role authenticated");
      await c.query(`select ${cols[t] || "*"} from public."${t}" limit 1`);
      ok++;
    } catch (e) {
      failed.push(`${t}: ${e.message}`);
    } finally {
      await c.query("rollback");
    }
  }
  await c.end();
  console.log(`readable as authenticated: ${ok}/${tables.length + 1}`);
  for (const f of failed) console.log("FAIL " + f);
  process.exit(failed.length ? 1 : 0);
})().catch((e) => {
  console.error("smoke error:", e.message);
  process.exit(1);
});
