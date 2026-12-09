// Exercises student / parent writes as an RLS user (same claims as withRLS) inside one
// transaction that is always rolled back. Usage: node deploy/people-smoke.cjs admin@example.com
require("dotenv").config({ quiet: true });
const { Client } = require("pg");

(async () => {
  const c = new Client({ connectionString: process.env.DIRECT_URL, ssl: { rejectUnauthorized: false } });
  await c.connect();
  const u = await c.query("select id from auth.users where lower(email) = lower($1)", [process.argv[2] || ""]);
  if (!u.rows.length) throw new Error("no such user");
  const branch = await c.query("select id, code from branches where is_active order by created_at limit 1");
  const branchId = branch.rows[0].id;
  const steps = [];
  const step = async (name, sql, params) => {
    try {
      const r = await c.query(sql, params);
      steps.push(`ok    ${name}`);
      return r;
    } catch (e) {
      steps.push(`FAIL  ${name}: ${e.message}`);
      throw e;
    }
  };
  await c.query("begin");
  try {
    await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: u.rows[0].id, role: "authenticated" })]);
    await c.query("set local role authenticated");
    const g1 = await step("create parent (mother)", "insert into guardians (branch_id, full_name, phone, email, updated_at) values ($1, 'Smoke Mother', '+628120000001', 'smoke.mother@example.com', now()) returning id", [branchId]);
    const g2 = await step("create parent (father)", "insert into guardians (branch_id, full_name, phone, updated_at) values ($1, 'Smoke Father', '+628120000002', now()) returning id", [branchId]);
    const code = await step("allocate student code", "select public.next_student_code($1::uuid) as code", [branchId]);
    steps.push(`      -> ${code.rows[0].code}`);
    const s = await step(
      "create student",
      "insert into students (branch_id, student_code, full_name, date_of_birth, photo_consent, updated_at) values ($1, $2, 'Smoke Student', '2016-05-01', true, now()) returning id",
      [branchId, code.rows[0].code],
    );
    const sid = s.rows[0].id;
    await step("link mother (primary + billing)", "insert into student_guardians (student_id, guardian_id, relationship, is_primary, is_billing_contact) values ($1, $2, 'MOTHER', true, true)", [sid, g1.rows[0].id]);
    await step("link father", "insert into student_guardians (student_id, guardian_id, relationship) values ($1, $2, 'FATHER')", [sid, g2.rows[0].id]);
    await step("make father primary", "update student_guardians set is_primary = (guardian_id = $2) where student_id = $1", [sid, g2.rows[0].id]);
    await step("update student + status", "update students set nickname = 'Smokey', school_name = 'SD Smoke', status = 'INACTIVE' where id = $1", [sid]);
    await step("update parent", "update guardians set address = 'Jl. Smoke 1', whatsapp_opt_in = false where id = $1", [g1.rows[0].id]);
    await step("unlink mother", "delete from student_guardians where student_id = $1 and guardian_id = $2", [sid, g1.rows[0].id]);
    const check = await step(
      "read back",
      "select s.student_code, s.status, (select count(*)::int from student_guardians sg where sg.student_id = s.id) as parents, (select bool_or(is_primary) from student_guardians sg where sg.student_id = s.id) as has_primary from students s where s.id = $1",
      [sid],
    );
    steps.push(`      -> ${JSON.stringify(check.rows[0])}`);
  } catch {
    // reported in steps
  } finally {
    await c.query("rollback");
    await c.end();
  }
  console.log(steps.join("\n"));
  console.log("rolled back — nothing saved (the student-code counter is rolled back too)");
})().catch((e) => {
  console.error("smoke error:", e.message);
  process.exit(1);
});
