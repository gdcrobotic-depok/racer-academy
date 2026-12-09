// Exercises the course-admin writes as an RLS user (same claims as withRLS) inside
// one transaction that is always rolled back. Usage: node deploy/course-admin-smoke.cjs admin@example.com
require("dotenv").config({ quiet: true });
const { Client } = require("pg");

(async () => {
  const c = new Client({ connectionString: process.env.DIRECT_URL, ssl: { rejectUnauthorized: false } });
  await c.connect();
  const u = await c.query("select id from auth.users where lower(email) = lower($1)", [process.argv[2] || ""]);
  if (!u.rows.length) throw new Error("no such user");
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
    const course = await step(
      "create course",
      `insert into courses (code, slug, name, track, level, min_age, max_age, session_duration_minutes, updated_at)
       values ('SMOKE-1', 'smoke-test-course', 'Smoke test course', 'ROBOTICS', 1, 7, 12, 90, now()) returning id`,
    );
    const courseId = course.rows[0].id;
    const mod = await step("add module", "insert into course_modules (course_id, sort_order, title) values ($1, 1, 'Module A') returning id", [courseId]);
    const moduleId = mod.rows[0].id;
    const l1 = await step("add lesson 1", "insert into lessons (module_id, sort_order, title) values ($1, 1, 'Lesson 1') returning id", [moduleId]);
    const l2 = await step("add lesson 2", "insert into lessons (module_id, sort_order, title) values ($1, 2, 'Lesson 2') returning id", [moduleId]);
    await step("reorder: park lesson 1", "update lessons set sort_order = -1 where id = $1", [l1.rows[0].id]);
    await step("reorder: lesson 2 -> 1", "update lessons set sort_order = 1 where id = $1", [l2.rows[0].id]);
    await step("reorder: lesson 1 -> 2", "update lessons set sort_order = 2 where id = $1", [l1.rows[0].id]);
    await step("update course + total_sessions", "update courses set name = 'Smoke test course 2', total_sessions = 2, is_trial_available = false where id = $1", [courseId]);
    await step("delete lesson", "delete from lessons where id = $1", [l2.rows[0].id]);
    const check = await step("read back", "select name, total_sessions from courses where id = $1", [courseId]);
    steps.push(`      -> ${JSON.stringify(check.rows[0])}`);
  } catch {
    // reported in steps
  } finally {
    await c.query("rollback");
    await c.end();
  }
  console.log(steps.join("\n"));
  console.log("rolled back — nothing saved");
})().catch((e) => {
  console.error("smoke error:", e.message);
  process.exit(1);
});
