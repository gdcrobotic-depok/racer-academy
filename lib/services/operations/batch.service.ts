import "server-only";
import type { Db } from "@/lib/db/prisma";
import { hhmmToMinutes } from "@/lib/constants/operations";
import { AppError, Errors } from "@/lib/utils/errors";
import type { CreateBatchInput } from "@/lib/validations/batch";
import { generateSessionsForBatch } from "./session-generator";

type BranchFilter = { branchId?: { in: string[] } };
const toDate = (key: string) => new Date(`${key}T00:00:00Z`);

// ── Create ──────────────────────────────────────────────────────────────────────

export async function createBatch(tx: Db, input: CreateBatchInput) {
  const roomIds = [...new Set([input.defaultRoomId, ...input.schedules.flatMap((s) => (s.roomId ? [s.roomId] : []))])];

  const [branch, course, teacher, rooms] = await Promise.all([
    tx.branch.findFirst({ where: { id: input.branchId, isActive: true }, select: { code: true } }),
    tx.course.findFirst({ where: { id: input.courseId, isActive: true }, select: { code: true } }),
    tx.teacherProfile.findFirst({ where: { id: input.primaryTeacherId, isActive: true }, select: { userId: true } }),
    tx.room.findMany({ where: { id: { in: roomIds }, branchId: input.branchId, isActive: true }, select: { id: true, capacity: true } }),
  ]);
  if (!branch) throw Errors.notFound("Branch");
  if (!course) throw Errors.validation("Course not available", { courseId: ["Pick an active course"] });
  if (!teacher) throw Errors.validation("Teacher not found", { primaryTeacherId: ["Pick an active teacher"] });
  if (rooms.length !== roomIds.length) {
    throw Errors.validation("Every room must belong to this branch", { defaultRoomId: ["Room not in branch"] });
  }

  const teachesHere = await tx.userRole.findFirst({
    where: { userId: teacher.userId, role: "TEACHER", branchId: input.branchId },
    select: { id: true },
  });
  if (!teachesHere) {
    throw Errors.validation("This teacher is not assigned to the branch", { primaryTeacherId: ["Not at this branch"] });
  }

  const defaultRoom = rooms.find((r) => r.id === input.defaultRoomId)!;
  if (input.capacity > defaultRoom.capacity) {
    throw Errors.validation("Capacity exceeds the room size", { capacity: [`Room holds ${defaultRoom.capacity}`] });
  }

  const code = await nextBatchCode(tx, `${branch.code}-${course.code}-${input.startDate.slice(0, 7).replace("-", "")}`);

  const batch = await tx.classBatch.create({
    data: {
      code,
      name: input.name,
      branchId: input.branchId,
      courseId: input.courseId,
      primaryTeacherId: input.primaryTeacherId,
      defaultRoomId: input.defaultRoomId,
      capacity: input.capacity,
      startDate: toDate(input.startDate),
      endDate: input.endDate ? toDate(input.endDate) : null,
      status: "OPEN",
      schedules: {
        create: input.schedules.map((s) => ({
          dayOfWeek: s.dayOfWeek,
          startMinute: hhmmToMinutes(s.startTime),
          endMinute: hhmmToMinutes(s.endTime),
          roomId: s.roomId ?? null,
          effectiveFrom: toDate(input.startDate),
          effectiveTo: input.endDate ? toDate(input.endDate) : null,
        })),
      },
    },
    select: { id: true, code: true },
  });

  const generation =
    input.generateWeeks > 0
      ? await generateSessionsForBatch(tx, batch.id, input.generateWeeks)
      : { created: 0, conflicts: [] };

  return { batchId: batch.id, code: batch.code, ...generation };
}

/** BDG-PY-1-202611A, BDG-PY-1-202611B … (unique constraint is the final guard). */
async function nextBatchCode(tx: Db, prefix: string): Promise<string> {
  const base = prefix.slice(0, 28);
  const taken = await tx.classBatch.count({ where: { code: { startsWith: base } } });
  if (taken >= 26) throw new AppError("CONFLICT", "Too many batches with this course and month; adjust the start date.");
  return `${base}${String.fromCharCode(65 + taken)}`;
}

// ── Queries ─────────────────────────────────────────────────────────────────────

export async function listBatches(db: Db, branchFilter: BranchFilter, status?: string) {
  return db.classBatch.findMany({
    where: {
      ...branchFilter,
      ...(status === "ACTIVE"
        ? { status: { in: ["PLANNED", "OPEN", "ONGOING"] } }
        : status
          ? { status: status as "OPEN" }
          : {}),
    },
    orderBy: [{ status: "asc" }, { startDate: "desc" }],
    take: 200,
    select: {
      id: true,
      code: true,
      name: true,
      status: true,
      capacity: true,
      startDate: true,
      endDate: true,
      branch: { select: { code: true, timezone: true } },
      course: { select: { name: true } },
      primaryTeacher: { select: { user: { select: { fullName: true } } } },
      schedules: { select: { dayOfWeek: true, startMinute: true, endMinute: true } },
      _count: { select: { enrollments: { where: { status: "ACTIVE" } } } },
      sessions: {
        where: { status: "SCHEDULED", startsAt: { gte: new Date() } },
        orderBy: { startsAt: "asc" },
        take: 1,
        select: { startsAt: true },
      },
    },
  });
}

export async function getBatchDetail(db: Db, batchId: string) {
  return db.classBatch.findUnique({
    where: { id: batchId },
    select: {
      id: true,
      code: true,
      name: true,
      status: true,
      capacity: true,
      startDate: true,
      endDate: true,
      branchId: true,
      branch: { select: { name: true, code: true, timezone: true } },
      course: {
        select: { id: true, name: true, totalSessions: true, requiredKitType: { select: { id: true, name: true } } },
      },
      primaryTeacher: { select: { id: true, user: { select: { fullName: true } } } },
      defaultRoom: { select: { name: true } },
      schedules: {
        orderBy: [{ dayOfWeek: "asc" }, { startMinute: "asc" }],
        select: { id: true, dayOfWeek: true, startMinute: true, endMinute: true, room: { select: { name: true } } },
      },
      sessions: {
        orderBy: { startsAt: "asc" },
        select: {
          id: true,
          sessionNumber: true,
          startsAt: true,
          endsAt: true,
          status: true,
          room: { select: { name: true } },
          teacher: { select: { user: { select: { fullName: true } } } },
          lesson: { select: { title: true } },
          _count: { select: { attendance: { where: { status: { in: ["PRESENT", "LATE"] } } } } },
        },
      },
      enrollments: {
        where: { status: { in: ["ACTIVE", "PAUSED"] } },
        orderBy: { student: { fullName: "asc" } },
        select: {
          id: true,
          status: true,
          startDate: true,
          student: { select: { id: true, fullName: true, studentCode: true } },
        },
      },
      kitAssignments: {
        where: { returnedAt: null },
        select: { id: true, studentId: true, kit: { select: { id: true, serialNumber: true } } },
      },
    },
  });
}

export async function getBatchBranchId(db: Db, batchId: string): Promise<string> {
  const b = await db.classBatch.findUnique({ where: { id: batchId }, select: { branchId: true } });
  if (!b) throw Errors.notFound("Batch");
  return b.branchId;
}

/** Students of the branch not already active in the batch — for the enrol picker. */
export async function listEnrollableStudents(db: Db, branchId: string, batchId: string) {
  return db.student.findMany({
    where: {
      branchId,
      status: "ACTIVE",
      deletedAt: null,
      enrollments: { none: { batchId, status: { in: ["ACTIVE", "PAUSED"] } } },
    },
    orderBy: { fullName: "asc" },
    take: 500,
    select: { id: true, fullName: true, studentCode: true },
  });
}

// ── Enrolment ───────────────────────────────────────────────────────────────────

/**
 * Enrols a student with a capacity check under a row lock on the batch, so two
 * concurrent enrolments cannot both take the last seat. Re-activates a withdrawn
 * enrolment instead of failing on the unique (student, batch) key.
 */
export async function enrollStudent(tx: Db, input: { batchId: string; studentId: string; startDate: string }) {
  const rows = await tx.$queryRaw<{ capacity: number; status: string; branchId: string }[]>`
    select capacity, status::text as status, branch_id as "branchId"
      from class_batches where id = ${input.batchId}::uuid for update`;
  const batch = rows[0];
  if (!batch) throw Errors.notFound("Batch");
  if (batch.status === "COMPLETED" || batch.status === "CANCELLED") {
    throw Errors.conflict(`This batch is ${batch.status.toLowerCase()}.`);
  }

  const student = await tx.student.findUnique({ where: { id: input.studentId }, select: { branchId: true, status: true } });
  if (!student) throw Errors.notFound("Student");
  if (student.branchId !== batch.branchId) throw Errors.validation("The student belongs to another branch.");

  const active = await tx.enrollment.count({ where: { batchId: input.batchId, status: "ACTIVE" } });
  if (active >= batch.capacity) throw Errors.conflict("This batch is full.");

  const existing = await tx.enrollment.findUnique({
    where: { studentId_batchId: { studentId: input.studentId, batchId: input.batchId } },
    select: { id: true, status: true },
  });
  if (existing && existing.status !== "WITHDRAWN" && existing.status !== "COMPLETED") {
    throw Errors.conflict("The student is already enrolled in this batch.");
  }

  const data = { status: "ACTIVE" as const, startDate: toDate(input.startDate), endDate: null, withdrawReason: null };
  return existing
    ? tx.enrollment.update({ where: { id: existing.id }, data, select: { id: true } })
    : tx.enrollment.create({ data: { ...data, studentId: input.studentId, batchId: input.batchId }, select: { id: true } });
}

export async function withdrawEnrollment(tx: Db, input: { enrollmentId: string; reason: string }) {
  const enrollment = await tx.enrollment.findUnique({
    where: { id: input.enrollmentId },
    select: { status: true, studentId: true, batchId: true },
  });
  if (!enrollment) throw Errors.notFound("Enrollment");
  if (enrollment.status === "WITHDRAWN") return;

  const openKit = await tx.kitAssignment.findFirst({
    where: { studentId: enrollment.studentId, batchId: enrollment.batchId, returnedAt: null },
    select: { id: true },
  });
  if (openKit) throw Errors.conflict("Return the student's kit before withdrawing the enrolment.");

  await tx.enrollment.update({
    where: { id: input.enrollmentId },
    data: { status: "WITHDRAWN", endDate: new Date(), withdrawReason: input.reason },
  });
  // Stop recurring billing; already-issued invoices stay as they are.
  await tx.subscription.updateMany({
    where: { enrollmentId: input.enrollmentId, status: { in: ["ACTIVE", "PAUSED"] } },
    data: { status: "ENDED" },
  });
}

export async function cancelClassSession(tx: Db, sessionId: string, reason: string) {
  const res = await tx.classSession.updateMany({
    where: { id: sessionId, status: "SCHEDULED" },
    data: { status: "CANCELLED", cancelReason: reason },
  });
  if (res.count === 0) throw Errors.conflict("Only scheduled sessions can be cancelled.");
}
