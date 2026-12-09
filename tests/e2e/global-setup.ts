import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";
import { Client } from "pg";
import { chartOfAccounts } from "../../prisma/seed-data/chart-of-accounts";
import { resolveSupabaseEnv } from "./support/supabase-env";
import { createDb } from "./support/db";
import { STATE_FILE, type SeedState } from "./support/state";

const root = fileURLToPath(new URL("../../", import.meta.url));
const SQL_FILES = [
  "tests/e2e/sql/public-grants.sql",
  "prisma/sql/01_integrity.sql",
  "prisma/sql/02_rls.sql",
  "prisma/sql/03_module2.sql",
  "prisma/sql/04_billing.sql",
  "prisma/sql/05_accounting.sql",
];
const EMAIL_DOMAIN = "e2e.racer";

/**
 * Once per run: wipe test auth users, rebuild the public schema exactly as production
 * (prisma db push + SQL 01–05), seed a small academy and write the credentials to
 * tests/e2e/.state/seed.json for the specs.
 */
export default async function globalSetup() {
  const sb = resolveSupabaseEnv();

  // 1. Remove test users from previous runs (their profiles go with the schema reset).
  const pg = new Client({ connectionString: sb.dbUrl });
  await pg.connect();
  await pg.query("delete from auth.users where email like $1", [`%@${EMAIL_DOMAIN}`]);
  await pg.end();

  // 2. Schema.
  execSync("npx prisma db push --force-reset --accept-data-loss", {
    cwd: root,
    stdio: "inherit",
    env: { ...process.env, DATABASE_URL: sb.dbUrl, DIRECT_URL: sb.dbUrl },
  });
  const sql = new Client({ connectionString: sb.dbUrl });
  await sql.connect();
  try {
    for (const file of SQL_FILES) {
      try {
        await sql.query(readFileSync(`${root}${file}`, "utf8"));
      } catch (error) {
        throw new Error(`Applying ${file} failed: ${(error as Error).message}`);
      }
    }
  } finally {
    await sql.end();
  }

  // 3. Auth users with known passwords (email pre-confirmed, no SMTP needed).
  const admin = createClient(sb.apiUrl, sb.serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const makeUser = async (key: string, fullName: string) => {
    const email = `${key}@${EMAIL_DOMAIN}`;
    const password = `E2e-${randomBytes(9).toString("base64url")}`;
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: fullName } });
    if (error || !data.user) throw new Error(`Creating ${email} failed: ${error?.message}`);
    return { id: data.user.id, email, password, fullName };
  };
  const [managerUser, teacherUser, parentUser] = [
    await makeUser("manager", "Maya Manager"),
    await makeUser("teacher", "Tono Teacher"),
    await makeUser("parent", "Putri Parent"),
  ];

  // 4. Academy data (service connection, like the production seed).
  const db = createDb();
  try {
    const ids = new Map<string, string>();
    for (const a of chartOfAccounts) {
      const row = await db.account.create({
        data: {
          code: a.code,
          name: a.name,
          type: a.type,
          subtype: a.subtype,
          normalBalance: a.normalBalance,
          cashFlowCategory: a.cashFlowCategory ?? null,
          isPostable: a.isPostable ?? true,
          systemKey: a.systemKey ?? null,
          parentId: a.parentCode ? ids.get(a.parentCode)! : null,
        },
        select: { id: true },
      });
      ids.set(a.code, row.id);
    }

    const branch = await db.branch.create({
      data: { code: "E2E", name: "E2E Campus", city: "Bandung", address: "Jl. Uji Coba No. 1", timezone: "Asia/Jakarta" },
      select: { id: true },
    });
    const course = await db.course.create({
      data: { code: "E2E-ROBO", slug: "e2e-robotics", name: "Robotika E2E", track: "ROBOTICS", minAge: 5, maxAge: 15 },
      select: { id: true },
    });
    const room = await db.room.create({ data: { branchId: branch.id, name: "Lab E2E", capacity: 12 }, select: { id: true } });

    await db.userRole.createMany({
      data: [
        { userId: managerUser.id, role: "BRANCH_MANAGER", branchId: branch.id },
        { userId: teacherUser.id, role: "TEACHER", branchId: branch.id },
        { userId: parentUser.id, role: "PARENT", branchId: branch.id },
      ],
    });
    const teacher = await db.teacherProfile.create({
      data: { userId: teacherUser.id, employeeCode: "T-E2E", maxStudentsPerSlot: 8 },
      select: { id: true },
    });

    // Bookable free-trial slots: 10:00 and 13:00 WIB, two and three days out.
    const day = 86_400_000;
    const base = Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate());
    for (const d of [2, 3]) {
      for (const hourUtc of [3, 6]) {
        const startsAt = new Date(base + d * day + hourUtc * 3_600_000);
        await db.trialSlot.create({
          data: { branchId: branch.id, teacherId: teacher.id, roomId: room.id, courseId: course.id, startsAt, endsAt: new Date(startsAt.getTime() + 3_600_000), capacity: 4 },
        });
      }
    }

    // A family with portal login, enrolled in the teacher's batch.
    const guardian = await db.guardian.create({
      data: { branchId: branch.id, fullName: parentUser.fullName, phone: "+6281200009999", email: parentUser.email, userId: parentUser.id },
      select: { id: true },
    });
    const student = await db.student.create({
      data: {
        branchId: branch.id,
        studentCode: "RCR-E2E-0001",
        fullName: "Raka Pratama",
        nickname: "Raka",
        guardians: { create: { guardianId: guardian.id, isPrimary: true, isBillingContact: true } },
      },
      select: { id: true },
    });
    const batch = await db.classBatch.create({
      data: {
        code: "E2E-ROBO-A",
        name: "Robotika Sabtu",
        branchId: branch.id,
        courseId: course.id,
        primaryTeacherId: teacher.id,
        defaultRoomId: room.id,
        capacity: 8,
        startDate: new Date("2026-01-01T00:00:00Z"),
        status: "ONGOING",
      },
      select: { id: true },
    });
    await db.enrollment.create({ data: { batchId: batch.id, studentId: student.id, startDate: new Date("2026-01-01T00:00:00Z") } });

    const state: SeedState = {
      branchId: branch.id,
      courseId: course.id,
      roomId: room.id,
      batchId: batch.id,
      teacherId: teacher.id,
      guardianId: guardian.id,
      studentId: student.id,
      studentName: "Raka",
      users: { manager: managerUser, teacher: teacherUser, parent: parentUser },
    };
    mkdirSync(new URL(".", STATE_FILE), { recursive: true });
    writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
  } finally {
    await db.$disconnect();
  }
}
