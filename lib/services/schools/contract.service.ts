import "server-only";
import type { Db } from "@/lib/db/prisma";
import { nextDocumentNumber } from "@/lib/services/accounting/doc-helpers";
import { enrollStudent, withdrawEnrollment } from "@/lib/services/operations/batch.service";
import { generateSessionsForBatch } from "@/lib/services/operations/session-generator";
import { dateFromKey, dateKeyInZone, dateKeyOfDateColumn } from "@/lib/utils/dates";
import { Errors } from "@/lib/utils/errors";
import { toRupiah } from "@/lib/utils/money";
import type { ContractInput, WeeklySlot } from "@/lib/validations/schools";
import { advanceDeal } from "./school.service";
import { countSessions, daysInclusive } from "./school-math";

/**
 * School contracts. A contract is drafted, sent, and on activation becomes an on-site
 * class: a ClassBatch at the school's "room" with weekly schedules and generated sessions,
 * so teachers see it in their schedule and run attendance exactly like any other class.
 */

const hhmm = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

export function parseWeeklySchedule(json: unknown): WeeklySlot[] {
  return Array.isArray(json)
    ? json.filter((s): s is WeeklySlot => !!s && typeof s === "object" && typeof (s as WeeklySlot).dayOfWeek === "number")
    : [];
}

async function assertContractParties(tx: Db, input: ContractInput) {
  const school = await tx.school.findUnique({ where: { id: input.schoolId }, select: { branchId: true, isActive: true } });
  if (!school?.isActive) throw Errors.validation("Choose an active school", { schoolId: ["Inactive or missing"] });
  const [course, teacher, deal] = await Promise.all([
    tx.course.findFirst({ where: { id: input.courseId, isActive: true }, select: { id: true } }),
    tx.teacherProfile.findFirst({ where: { id: input.teacherId, isActive: true }, select: { userId: true } }),
    input.dealId ? tx.schoolDeal.findFirst({ where: { id: input.dealId, schoolId: input.schoolId }, select: { id: true } }) : null,
  ]);
  if (!course) throw Errors.validation("Choose an active course", { courseId: ["Not available"] });
  if (!teacher) throw Errors.validation("Choose an active teacher", { teacherId: ["Not available"] });
  if (input.dealId && !deal) throw Errors.validation("That opportunity belongs to another school", { dealId: ["Mismatch"] });
  const teachesHere = await tx.userRole.findFirst({ where: { userId: teacher.userId, role: "TEACHER", branchId: school.branchId }, select: { id: true } });
  if (!teachesHere) throw Errors.validation("This teacher is not assigned to the school's branch", { teacherId: ["Not at this branch"] });
  return school.branchId;
}

export async function saveContract(tx: Db, input: ContractInput, actorId: string) {
  const branchId = await assertContractParties(tx, input);
  const days = input.weeklySchedule.map((s) => s.dayOfWeek);
  const data = {
    schoolId: input.schoolId,
    branchId,
    dealId: input.dealId ?? null,
    courseId: input.courseId,
    teacherId: input.teacherId,
    title: input.title,
    academicYear: input.academicYear,
    termLabel: input.termLabel ?? null,
    startDate: dateFromKey(input.startDate),
    endDate: dateFromKey(input.endDate),
    pricingModel: input.pricingModel,
    pricePerStudent: input.pricingModel === "PER_STUDENT_MONTHLY" ? input.pricePerStudent : 0,
    minBilledStudents: input.pricingModel === "PER_STUDENT_MONTHLY" ? input.minBilledStudents : 0,
    flatFee: input.pricingModel === "FLAT_PER_TERM" ? input.flatFee : 0,
    installments: input.pricingModel === "FLAT_PER_TERM" ? input.installments : 1,
    taxPercent: input.taxPercent,
    paymentTermDays: input.paymentTermDays,
    maxStudents: input.maxStudents,
    plannedSessions: countSessions(input.startDate, input.endDate, days),
    weeklySchedule: input.weeklySchedule,
    location: input.location ?? null,
    notes: input.notes ?? null,
  };
  if (input.contractId) {
    const existing = await tx.schoolContract.findUnique({ where: { id: input.contractId }, select: { status: true } });
    if (!existing) throw Errors.notFound("Contract");
    if (existing.status !== "DRAFT" && existing.status !== "SENT") throw Errors.conflict("Only draft or sent contracts can be edited.");
    return tx.schoolContract.update({ where: { id: input.contractId }, data, select: { id: true, number: true } });
  }
  const number = await nextDocumentNumber(tx, "SCT", branchId, input.startDate);
  const contract = await tx.schoolContract.create({ data: { ...data, number, createdById: actorId }, select: { id: true, number: true } });
  await tx.schoolActivity.create({ data: { schoolId: input.schoolId, dealId: input.dealId ?? null, type: "CONTRACT", summary: `Contract ${number} drafted: ${input.title}`, actorId } });
  await advanceDeal(tx, input.dealId, "PROPOSAL", actorId);
  return contract;
}

async function lockContract(tx: Db, contractId: string) {
  await tx.$queryRaw`select id from school_contracts where id = ${contractId}::uuid for update`;
  const c = await tx.schoolContract.findUnique({
    where: { id: contractId },
    select: {
      id: true,
      number: true,
      status: true,
      title: true,
      schoolId: true,
      branchId: true,
      dealId: true,
      courseId: true,
      teacherId: true,
      startDate: true,
      endDate: true,
      maxStudents: true,
      weeklySchedule: true,
      school: { select: { name: true, code: true, roomId: true } },
      branch: { select: { code: true, timezone: true } },
      batch: { select: { id: true } },
    },
  });
  if (!c) throw Errors.notFound("Contract");
  return c;
}

/** The school's on-site room (one per school), created on first use. */
async function ensureSchoolRoom(tx: Db, c: Awaited<ReturnType<typeof lockContract>>) {
  if (c.school.roomId) {
    await tx.room.update({ where: { id: c.school.roomId }, data: { isActive: true, capacity: { set: Math.max(c.maxStudents, 1) } } });
    return c.school.roomId;
  }
  const name = `@ ${c.school.name}`.slice(0, 80);
  const room =
    (await tx.room.findFirst({ where: { branchId: c.branchId, name }, select: { id: true } })) ??
    (await tx.room.create({ data: { branchId: c.branchId, name, capacity: Math.max(c.maxStudents, 1) }, select: { id: true } }));
  await tx.school.update({ where: { id: c.schoolId }, data: { roomId: room.id } });
  return room.id;
}

async function batchCodeFor(tx: Db, schoolCode: string, startKey: string) {
  const base = `${schoolCode}-${startKey.slice(0, 7).replace("-", "")}`.slice(0, 28);
  const taken = await tx.classBatch.count({ where: { code: { startsWith: base } } });
  return taken === 0 ? base : `${base}${String.fromCharCode(64 + taken + 1)}`;
}

export async function activateContract(tx: Db, input: { contractId: string; signedAt?: string; signedByName?: string; actorId: string }) {
  const c = await lockContract(tx, input.contractId);
  if (c.status !== "DRAFT" && c.status !== "SENT") throw Errors.conflict(`A ${c.status.toLowerCase()} contract can't be activated.`);
  if (c.batch) throw Errors.conflict("This contract already has a class.");
  const startKey = dateKeyOfDateColumn(c.startDate);
  const endKey = dateKeyOfDateColumn(c.endDate);
  const today = dateKeyInZone(new Date(), c.branch.timezone);
  if (endKey < today) throw Errors.conflict("The contract period is already over. Adjust the dates first.");
  const schedule = parseWeeklySchedule(c.weeklySchedule);
  if (schedule.length === 0) throw Errors.validation("Add the weekly class times first.");

  const roomId = await ensureSchoolRoom(tx, c);
  const batch = await tx.classBatch.create({
    data: {
      code: await batchCodeFor(tx, c.school.code, startKey),
      name: `${c.school.name} — ${c.title}`.slice(0, 150),
      branchId: c.branchId,
      courseId: c.courseId,
      primaryTeacherId: c.teacherId,
      defaultRoomId: roomId,
      capacity: c.maxStudents,
      startDate: c.startDate,
      endDate: c.endDate,
      status: startKey <= today ? "ONGOING" : "OPEN",
      schoolContractId: c.id,
      schedules: {
        create: schedule.map((s) => ({
          dayOfWeek: s.dayOfWeek,
          startMinute: hhmm(s.startTime),
          endMinute: hhmm(s.endTime),
          roomId: null,
          effectiveFrom: c.startDate,
          effectiveTo: c.endDate,
        })),
      },
    },
    select: { id: true, code: true },
  });
  const weeks = Math.ceil(daysInclusive(today > startKey ? today : startKey, endKey) / 7) + 1;
  const generation = await generateSessionsForBatch(tx, batch.id, weeks);

  await tx.schoolContract.update({
    where: { id: c.id },
    data: {
      status: "ACTIVE",
      activatedAt: new Date(),
      signedAt: input.signedAt ? dateFromKey(input.signedAt) : dateFromKey(today),
      signedByName: input.signedByName ?? null,
    },
  });
  await tx.schoolActivity.create({
    data: {
      schoolId: c.schoolId,
      dealId: c.dealId,
      type: "CONTRACT",
      summary: `Contract ${c.number} signed${input.signedByName ? ` by ${input.signedByName}` : ""} and activated: class ${batch.code}, ${generation.created} session(s) scheduled`,
      actorId: input.actorId,
    },
  });
  await advanceDeal(tx, c.dealId, "WON", input.actorId);
  return { batchId: batch.id, batchCode: batch.code, ...generation };
}

/** Ends an active contract: future sessions are cancelled, the class and enrolments close. */
export async function endContract(tx: Db, input: { contractId: string; kind: "complete" | "terminate"; reason?: string; actorId: string }) {
  const c = await lockContract(tx, input.contractId);
  if (c.status !== "ACTIVE") throw Errors.conflict("Only active contracts can be ended.");
  if (input.kind === "terminate" && !input.reason) throw Errors.validation("Give a reason", { reason: ["Required"] });
  const now = new Date();
  if (c.batch) {
    await tx.classSession.updateMany({
      where: { batchId: c.batch.id, status: "SCHEDULED", startsAt: { gt: now } },
      data: { status: "CANCELLED", cancelReason: input.kind === "terminate" ? `Contract terminated: ${input.reason}` : "Contract completed" },
    });
    await tx.classBatch.update({ where: { id: c.batch.id }, data: { status: "COMPLETED", endDate: dateFromKey(dateKeyInZone(now, c.branch.timezone)) } });
    await tx.enrollment.updateMany({ where: { batchId: c.batch.id, status: { in: ["ACTIVE", "PAUSED"] } }, data: { status: "COMPLETED", endDate: now } });
  }
  await tx.schoolContract.update({
    where: { id: c.id },
    data: { status: input.kind === "complete" ? "COMPLETED" : "TERMINATED", endedAt: now, endReason: input.reason ?? null },
  });
  await tx.schoolActivity.create({
    data: {
      schoolId: c.schoolId,
      dealId: c.dealId,
      type: "CONTRACT",
      summary: `Contract ${c.number} ${input.kind === "complete" ? "completed" : `terminated: ${input.reason}`}`,
      actorId: input.actorId,
    },
  });
}

export async function setContractDraftStatus(tx: Db, input: { contractId: string; action: "send" | "cancel" | "delete"; reason?: string; actorId: string }) {
  const c = await lockContract(tx, input.contractId);
  if (c.status !== "DRAFT" && c.status !== "SENT") throw Errors.conflict("Only draft or sent contracts can be changed this way.");
  if (input.action === "delete") {
    if (c.status !== "DRAFT") throw Errors.conflict("Only drafts can be deleted; cancel a sent contract instead.");
    await tx.schoolContract.delete({ where: { id: c.id } });
    return;
  }
  await tx.schoolContract.update({
    where: { id: c.id },
    data: input.action === "send" ? { status: "SENT", sentAt: new Date() } : { status: "CANCELLED", endedAt: new Date(), endReason: input.reason ?? null },
  });
  await tx.schoolActivity.create({
    data: {
      schoolId: c.schoolId,
      dealId: c.dealId,
      type: "CONTRACT",
      summary: input.action === "send" ? `Contract ${c.number} sent to the school` : `Contract ${c.number} cancelled${input.reason ? `: ${input.reason}` : ""}`,
      actorId: input.actorId,
    },
  });
  if (input.action === "send") await advanceDeal(tx, c.dealId, "NEGOTIATION", input.actorId);
}

/** Tops up sessions (e.g. after a long holiday the generator stopped early). */
export async function regenerateContractSessions(tx: Db, contractId: string) {
  const c = await lockContract(tx, contractId);
  if (c.status !== "ACTIVE" || !c.batch) throw Errors.conflict("Only active contracts have a class.");
  const today = dateKeyInZone(new Date(), c.branch.timezone);
  const weeks = Math.ceil(daysInclusive(today, dateKeyOfDateColumn(c.endDate)) / 7) + 1;
  return generateSessionsForBatch(tx, c.batch.id, Math.max(1, weeks));
}

// ── Roster ──────────────────────────────────────────────────────────────────────

/**
 * Adds pupils from the school's list. A pupil already registered for this school (same
 * name, case-insensitive) is re-used, so importing the same list twice is harmless.
 */
export async function addRoster(
  tx: Db,
  input: { contractId: string; startDate: string; students: { fullName: string; gradeLevel?: string; dateOfBirth?: string }[] },
) {
  const c = await lockContract(tx, input.contractId);
  if (c.status !== "ACTIVE" || !c.batch) throw Errors.conflict("Activate the contract before adding pupils.");
  const batchId = c.batch.id;
  let created = 0;
  let enrolled = 0;
  let already = 0;
  const seen = new Set<string>();
  for (const s of input.students) {
    const key = s.fullName.toLowerCase().replace(/\s+/g, " ");
    if (seen.has(key)) continue;
    seen.add(key);
    let student = await tx.student.findFirst({
      where: { schoolId: c.schoolId, fullName: { equals: s.fullName, mode: "insensitive" }, deletedAt: null },
      select: { id: true },
    });
    if (!student) {
      const code = await tx.$queryRaw<{ code: string }[]>`select public.next_student_code(${c.branchId}::uuid) as code`;
      student = await tx.student.create({
        data: {
          branchId: c.branchId,
          studentCode: code[0]!.code,
          fullName: s.fullName,
          gradeLevel: s.gradeLevel ?? null,
          dateOfBirth: s.dateOfBirth ? dateFromKey(s.dateOfBirth) : null,
          schoolName: c.school.name,
          schoolId: c.schoolId,
          notes: `School programme ${c.number}`,
        },
        select: { id: true },
      });
      created += 1;
    } else if (s.gradeLevel) {
      await tx.student.update({ where: { id: student.id }, data: { gradeLevel: s.gradeLevel } });
    }
    const existing = await tx.enrollment.findUnique({ where: { studentId_batchId: { studentId: student.id, batchId } }, select: { status: true } });
    if (existing?.status === "ACTIVE") {
      already += 1;
      continue;
    }
    await enrollStudent(tx, { batchId, studentId: student.id, startDate: input.startDate });
    enrolled += 1;
  }
  return { created, enrolled, already };
}

export async function withdrawFromRoster(tx: Db, input: { enrollmentId: string; reason: string; endDate: string }) {
  await withdrawEnrollment(tx, { enrollmentId: input.enrollmentId, reason: input.reason });
  await tx.enrollment.update({ where: { id: input.enrollmentId }, data: { endDate: dateFromKey(input.endDate) } });
}

// ── Queries ─────────────────────────────────────────────────────────────────────

export async function listContracts(db: Db, opts: { branchIds?: string[]; status?: string; schoolId?: string }) {
  const rows = await db.schoolContract.findMany({
    where: {
      ...(opts.branchIds ? { branchId: { in: opts.branchIds } } : {}),
      ...(opts.status ? { status: opts.status as "ACTIVE" } : {}),
      ...(opts.schoolId ? { schoolId: opts.schoolId } : {}),
    },
    orderBy: [{ status: "asc" }, { startDate: "desc" }],
    take: 300,
    select: {
      id: true,
      number: true,
      title: true,
      status: true,
      academicYear: true,
      termLabel: true,
      startDate: true,
      endDate: true,
      pricingModel: true,
      pricePerStudent: true,
      minBilledStudents: true,
      flatFee: true,
      plannedSessions: true,
      school: { select: { id: true, name: true } },
      branch: { select: { code: true } },
      course: { select: { name: true } },
      batch: {
        select: {
          id: true,
          _count: { select: { enrollments: { where: { status: "ACTIVE" } } } },
          sessions: { where: { status: "COMPLETED" }, select: { id: true } },
        },
      },
      invoices: { where: { status: { not: "VOID" } }, select: { total: true, amountPaid: true } },
    },
  });
  return rows.map(({ batch, invoices, ...r }) => ({
    ...r,
    batchId: batch?.id ?? null,
    activeStudents: batch?._count.enrollments ?? 0,
    sessionsDone: batch?.sessions.length ?? 0,
    invoiced: invoices.reduce((s, i) => s + toRupiah(i.total), 0),
    collected: invoices.reduce((s, i) => s + toRupiah(i.amountPaid), 0),
  }));
}

export async function getContract(db: Db, contractId: string) {
  const c = await db.schoolContract.findUnique({
    where: { id: contractId },
    select: {
      id: true,
      number: true,
      status: true,
      title: true,
      academicYear: true,
      termLabel: true,
      startDate: true,
      endDate: true,
      pricingModel: true,
      pricePerStudent: true,
      minBilledStudents: true,
      flatFee: true,
      installments: true,
      taxPercent: true,
      paymentTermDays: true,
      maxStudents: true,
      plannedSessions: true,
      weeklySchedule: true,
      location: true,
      notes: true,
      sentAt: true,
      signedAt: true,
      signedByName: true,
      activatedAt: true,
      endedAt: true,
      endReason: true,
      schoolId: true,
      branchId: true,
      dealId: true,
      courseId: true,
      teacherId: true,
      school: {
        select: {
          id: true,
          name: true,
          code: true,
          address: true,
          city: true,
          npwp: true,
          contacts: { where: { OR: [{ isPrimary: true }, { isBilling: true }] }, select: { fullName: true, position: true, phone: true, email: true, isBilling: true } },
        },
      },
      branch: { select: { name: true, code: true, timezone: true, address: true, phone: true, email: true } },
      course: { select: { name: true, code: true } },
      deal: { select: { id: true, title: true } },
      createdBy: { select: { fullName: true } },
      batch: {
        select: {
          id: true,
          code: true,
          status: true,
          enrollments: {
            orderBy: [{ status: "asc" }, { student: { fullName: "asc" } }],
            select: { id: true, status: true, startDate: true, endDate: true, student: { select: { id: true, fullName: true, studentCode: true, gradeLevel: true } } },
          },
          sessions: {
            orderBy: { startsAt: "asc" },
            select: { id: true, sessionNumber: true, startsAt: true, endsAt: true, status: true, teacher: { select: { user: { select: { fullName: true } } } }, _count: { select: { attendance: true } } },
          },
        },
      },
      invoices: {
        orderBy: { issueDate: "desc" },
        select: { id: true, number: true, periodKey: true, issueDate: true, dueDate: true, total: true, amountPaid: true, status: true, description: true },
      },
    },
  });
  if (!c) return null;
  const teacher = await db.teacherProfile.findUnique({ where: { id: c.teacherId }, select: { user: { select: { fullName: true } } } });
  const attendance = { marked: 0, present: 0 };
  if (c.batch) {
    const groups = await db.attendance.groupBy({ by: ["status"], where: { session: { batchId: c.batch.id } }, _count: { _all: true } });
    for (const g of groups) {
      attendance.marked += g._count._all;
      if (g.status === "PRESENT" || g.status === "LATE") attendance.present += g._count._all;
    }
  }
  return { ...c, teacherName: teacher?.user.fullName ?? "—", attendance };
}
