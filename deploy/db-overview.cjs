// Read-only overview of what is in the database: row counts per area, plus a few
// non-sensitive details (codes, statuses, dates). Usage: node deploy/db-overview.cjs
require("dotenv").config({ quiet: true });
const { Client } = require("pg");

const COUNTS = [
  ["Branches", "select count(*) from branches"],
  ["Rooms", "select count(*) from rooms"],
  ["Staff users (with a role)", "select count(distinct user_id) from user_roles where role <> 'PARENT' and role <> 'STUDENT'"],
  ["Teachers", "select count(*) from teacher_profiles"],
  ["Courses (active)", "select count(*) filter (where is_active) || ' / ' || count(*) from courses"],
  ["Course modules", "select count(*) from course_modules"],
  ["Lessons", "select count(*) from lessons"],
  ["Kit types / kits", "select (select count(*) from kit_types) || ' / ' || (select count(*) from kits)"],
  ["Leads", "select count(*) from leads"],
  ["Trial slots", "select count(*) from trial_slots"],
  ["Trial bookings", "select count(*) from trial_bookings"],
  ["Parents (guardians)", "select count(*) from guardians"],
  ["Students (active)", "select count(*) filter (where status = 'ACTIVE' and deleted_at is null) || ' / ' || count(*) from students"],
  ["Student ↔ parent links", "select count(*) from student_guardians"],
  ["Class batches", "select count(*) from class_batches"],
  ["Enrolments (active)", "select count(*) filter (where status = 'ACTIVE') || ' / ' || count(*) from enrollments"],
  ["Class sessions", "select count(*) from class_sessions"],
  ["Attendance records", "select count(*) from attendance"],
  ["Lesson progress", "select count(*) from lesson_progress"],
  ["Billing plans", "select count(*) from billing_plans"],
  ["Subscriptions", "select count(*) from subscriptions"],
  ["Invoices", "select count(*) from invoices"],
  ["Payments", "select count(*) from payments"],
  ["Expenses", "select count(*) from expenses"],
  ["Journal entries", "select count(*) from journal_entries"],
  ["Notifications queued/sent", "select count(*) filter (where status = 'QUEUED') || ' / ' || count(*) filter (where status = 'SENT') from notification_jobs"],
];

const DETAILS = [
  ["Branches", "select code, name, is_active from branches order by created_at"],
  ["Courses", "select code, name, is_active, total_sessions from courses order by code"],
  ["Class batches", "select b.code, b.status, b.capacity, (select count(*) from enrollments e where e.batch_id = b.id and e.status = 'ACTIVE') as enrolled from class_batches b order by b.created_at"],
  ["Students by branch / status", "select br.code as branch, s.status, count(*) from students s join branches br on br.id = s.branch_id where s.deleted_at is null group by 1, 2 order by 1, 2"],
  ["Sessions by status", "select status, count(*), min(starts_at)::date as first, max(starts_at)::date as last from class_sessions group by 1 order by 1"],
  ["Attendance by status", "select status, count(*) from attendance group by 1 order by 1"],
  ["Latest records created", `select 'student' as kind, max(created_at) as last from students
     union all select 'guardian', max(created_at) from guardians
     union all select 'batch', max(created_at) from class_batches
     union all select 'attendance', max(created_at) from attendance
     union all select 'lead', max(created_at) from leads`],
];

(async () => {
  const c = new Client({ connectionString: process.env.DIRECT_URL, ssl: { rejectUnauthorized: false } });
  await c.connect();
  console.log("== Row counts");
  for (const [label, sql] of COUNTS) {
    try {
      const r = await c.query(sql);
      console.log(`${label.padEnd(28)} ${Object.values(r.rows[0])[0]}`);
    } catch (e) {
      console.log(`${label.padEnd(28)} ERROR ${e.message}`);
    }
  }
  for (const [label, sql] of DETAILS) {
    const r = await c.query(sql);
    console.log(`\n== ${label}`);
    if (!r.rows.length) console.log("(none)");
    for (const row of r.rows) console.log(Object.values(row).map((v) => (v instanceof Date ? v.toISOString().slice(0, 16).replace("T", " ") : v)).join(" | "));
  }
  await c.end();
})().catch((e) => {
  console.error("overview error:", e.message);
  process.exit(1);
});
