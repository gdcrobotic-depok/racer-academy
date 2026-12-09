import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/db/prisma";
import { chartOfAccounts } from "@/prisma/seed-data/chart-of-accounts";

/**
 * Data builders for integration tests. They use the service connection (RLS bypassed),
 * exactly like the seed — RLS is exercised separately through withRLS().
 */

let seq = 0;
const next = () => ++seq;

export const TX = { maxWait: 30_000, timeout: 30_000 } as const;

/** Empties every table (TRUNCATE skips the row-level immutability triggers). */
export async function resetDatabase() {
  const tables = await prisma.$queryRaw<{ tablename: string }[]>`
    select tablename from pg_tables where schemaname = 'public' and tablename not like '\_prisma%'`;
  if (tables.length) {
    await prisma.$executeRawUnsafe(`truncate table ${tables.map((t) => `public."${t.tablename}"`).join(", ")} restart identity cascade`);
  }
  await prisma.$executeRawUnsafe("truncate table auth.users cascade");
}

export async function seedChartOfAccounts() {
  const ids = new Map<string, string>();
  for (const a of chartOfAccounts) {
    const row = await prisma.account.create({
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
}

export async function createBranch(code = `B${next()}`) {
  return prisma.branch.create({
    data: { code, name: `Branch ${code}`, timezone: "Asia/Jakarta", address: "Jl. Test 1" },
    select: { id: true, code: true },
  });
}

type Grant = { role: "SUPER_ADMIN" | "FINANCE" | "BRANCH_MANAGER" | "TEACHER" | "PARENT" | "STUDENT"; branchId?: string | null };

/** Inserts into auth.users (the sign-up trigger creates the profile) and grants roles. */
export async function createUser(name: string, grants: Grant[] = []) {
  const id = randomUUID();
  const email = `${name.toLowerCase().replace(/\W+/g, ".")}.${next()}@test.racer`;
  await prisma.$executeRaw`
    insert into auth.users (id, email, raw_user_meta_data)
    values (${id}::uuid, ${email}, ${JSON.stringify({ full_name: name })}::jsonb)`;
  if (grants.length) {
    await prisma.userRole.createMany({ data: grants.map((g) => ({ userId: id, role: g.role, branchId: g.branchId ?? null })) });
  }
  return { id, email, fullName: name };
}

export async function createTeacher(branchId: string, name = "Teacher") {
  const user = await createUser(name, [{ role: "TEACHER", branchId }]);
  const teacher = await prisma.teacherProfile.create({
    data: { userId: user.id, employeeCode: `T-${next()}`, maxStudentsPerSlot: 8 },
    select: { id: true },
  });
  return { user, teacherId: teacher.id };
}

export async function createRoom(branchId: string, capacity = 12) {
  return prisma.room.create({ data: { branchId, name: `Lab ${next()}`, capacity }, select: { id: true } });
}

export async function createCourse(opts: { kitTypeId?: string } = {}) {
  const n = next();
  return prisma.course.create({
    data: { code: `C-${n}`, slug: `course-${n}`, name: `Course ${n}`, track: "ROBOTICS", minAge: 6, maxAge: 16, requiredKitTypeId: opts.kitTypeId },
    select: { id: true, name: true },
  });
}

export async function createKitType() {
  return prisma.kitType.create({ data: { code: `KIT-${next()}`, name: "LEGO SPIKE Prime", unitCost: 6_500_000 }, select: { id: true } });
}

export async function createKit(branchId: string, kitTypeId: string) {
  return prisma.kit.create({ data: { branchId, kitTypeId, serialNumber: `SN-${next()}` }, select: { id: true } });
}

/** A guardian and child in the branch; `userId` links the guardian to a portal login. */
export async function createFamily(branchId: string, opts: { userId?: string } = {}) {
  const n = next();
  const guardian = await prisma.guardian.create({
    data: { branchId, fullName: `Parent ${n}`, phone: `+6281200${String(n).padStart(6, "0")}`, userId: opts.userId },
    select: { id: true },
  });
  const student = await prisma.student.create({
    data: {
      branchId,
      studentCode: `S-${n}`,
      fullName: `Child ${n}`,
      guardians: { create: { guardianId: guardian.id, isPrimary: true, isBillingContact: true } },
    },
    select: { id: true },
  });
  return { guardianId: guardian.id, studentId: student.id };
}

export async function createBatch(opts: { branchId: string; courseId: string; teacherId: string; roomId: string; capacity: number }) {
  return prisma.classBatch.create({
    data: {
      code: `BATCH-${next()}`,
      name: "Test batch",
      branchId: opts.branchId,
      courseId: opts.courseId,
      primaryTeacherId: opts.teacherId,
      defaultRoomId: opts.roomId,
      capacity: opts.capacity,
      startDate: new Date("2026-01-01T00:00:00Z"),
      status: "OPEN",
    },
    select: { id: true },
  });
}

export async function enrol(batchId: string, studentId: string) {
  return prisma.enrollment.create({
    data: { batchId, studentId, startDate: new Date("2026-01-01T00:00:00Z") },
    select: { id: true },
  });
}

let sessionHour = 0;
/** Sessions on distinct hours so room/teacher exclusion constraints never collide. */
export async function createSession(opts: { batchId: string; branchId: string; roomId: string; teacherId: string }) {
  const startsAt = new Date(Date.UTC(2030, 0, 1, 0) + ++sessionHour * 3_600_000 * 2);
  return prisma.classSession.create({
    data: { ...opts, sessionNumber: sessionHour, startsAt, endsAt: new Date(startsAt.getTime() + 3_600_000) },
    select: { id: true },
  });
}

export async function createLead(branchId: string) {
  const n = next();
  return prisma.lead.create({
    data: {
      branchId,
      parentName: `Lead parent ${n}`,
      parentPhone: `+6281300${String(n).padStart(6, "0")}`,
      childName: `Lead child ${n}`,
      childAge: 9,
      consentAt: new Date(),
    },
    select: { id: true },
  });
}

let slotHour = 0;
export async function createTrialSlot(opts: { branchId: string; teacherId: string; roomId: string; capacity: number; kitTypeId?: string }) {
  const startsAt = new Date(Date.now() + 3 * 86_400_000 + ++slotHour * 2 * 3_600_000);
  return prisma.trialSlot.create({
    data: { ...opts, startsAt, endsAt: new Date(startsAt.getTime() + 3_600_000) },
    select: { id: true },
  });
}

export async function createPlan(opts: { cycle: "MONTHLY" | "TERM"; price: number; registrationFee?: number; termMonths?: number; courseId?: string }) {
  return prisma.billingPlan.create({
    data: {
      code: `PLAN-${next()}`,
      name: `Plan ${opts.cycle}`,
      cycle: opts.cycle,
      price: opts.price,
      registrationFee: opts.registrationFee ?? 0,
      termMonths: opts.termMonths ?? null,
      courseId: opts.courseId ?? null,
    },
    select: { id: true },
  });
}

/** Natural balance (debit-normal → D−C, else C−D) per COA system key from posted lines. */
export async function balancesByKey(): Promise<Record<string, number>> {
  const rows = await prisma.$queryRaw<{ key: string; normal: string; debit: string; credit: string }[]>`
    select a.system_key as key, a.normal_balance::text as normal,
           coalesce(sum(l.debit), 0)::text as debit, coalesce(sum(l.credit), 0)::text as credit
      from accounts a
      left join journal_lines l on l.account_id = a.id
      left join journal_entries e on e.id = l.journal_entry_id and e.status in ('POSTED', 'REVERSED')
     where a.system_key is not null and (l.id is null or e.id is not null)
     group by a.system_key, a.normal_balance`;
  return Object.fromEntries(
    rows.map((r) => [r.key, r.normal === "DEBIT" ? Number(r.debit) - Number(r.credit) : Number(r.credit) - Number(r.debit)]),
  );
}
