import "server-only";
import { randomBytes } from "node:crypto";
import QRCode from "qrcode";
import { prisma, type Db } from "@/lib/db/prisma";
import { env } from "@/lib/env";
import { LATE_AFTER_MINUTES, type AttendanceStatusValue } from "@/lib/constants/operations";
import { signToken, verifyToken } from "@/lib/utils/crypto";
import { dateKeyInZone, formatDate, formatTime, timezoneLabel } from "@/lib/utils/dates";
import { AppError, Errors } from "@/lib/utils/errors";
import { evaluateBadges, notifyBadgeAwards } from "@/lib/services/lms/badge.service";
import { enqueueNotifications } from "@/lib/services/notifications/outbox.service";
import type { EnqueueInput } from "@/lib/services/notifications/types";

const QR_PURPOSE = "attendance-qr";
/** Long enough to scan and sign in on a phone; the QR on screen rotates every minute. */
const QR_TTL_SECONDS = 180;
const START_EARLY_MINUTES = 30;
const START_LATE_HOURS = 2;

interface QrPayload {
  sid: string;
  n: string;
}

const PRESENT_STATUSES: AttendanceStatusValue[] = ["PRESENT", "LATE"];

/** Enrolments that count for a session: active and started on or before the session's local date. */
function rosterWhere(batchId: string, startsAt: Date, timeZone: string) {
  const sessionDay = new Date(`${dateKeyInZone(startsAt, timeZone)}T00:00:00Z`);
  return { batchId, status: "ACTIVE" as const, startDate: { lte: sessionDay } };
}

// ── Access ──────────────────────────────────────────────────────────────────────

export async function getSessionAccess(db: Db, sessionId: string) {
  const s = await db.classSession.findUnique({
    where: { id: sessionId },
    select: { branchId: true, teacherId: true, batchId: true, status: true },
  });
  if (!s) throw Errors.notFound("Session");
  return s;
}

// ── Lifecycle ───────────────────────────────────────────────────────────────────

/** SCHEDULED → IN_PROGRESS. Allowed from 30 min before the start until 2 h after the end. */
export async function startSession(db: Db, sessionId: string) {
  const s = await db.classSession.findUnique({
    where: { id: sessionId },
    select: { status: true, startsAt: true, endsAt: true },
  });
  if (!s) throw Errors.notFound("Session");
  if (s.status === "IN_PROGRESS") return;
  if (s.status !== "SCHEDULED") throw Errors.conflict(`This session is ${s.status.toLowerCase()}.`);

  const now = Date.now();
  if (now < s.startsAt.getTime() - START_EARLY_MINUTES * 60_000 || now > s.endsAt.getTime() + START_LATE_HOURS * 3_600_000) {
    throw Errors.validation("A session can only be started around its scheduled time.");
  }

  await db.classSession.updateMany({
    where: { id: sessionId, status: "SCHEDULED" },
    data: { status: "IN_PROGRESS", startedAt: new Date(), qrNonce: randomBytes(8).toString("hex") },
  });
}

export async function setSessionLesson(db: Db, sessionId: string, lessonId: string | undefined) {
  const s = await db.classSession.findUnique({
    where: { id: sessionId },
    select: { status: true, batch: { select: { courseId: true } } },
  });
  if (!s) throw Errors.notFound("Session");
  if (s.status === "CANCELLED") throw Errors.conflict("This session is cancelled.");

  if (lessonId) {
    const lesson = await db.lesson.findFirst({
      where: { id: lessonId, module: { courseId: s.batch.courseId } },
      select: { id: true },
    });
    if (!lesson) throw Errors.validation("That lesson is not part of this course.");
  }
  await db.classSession.update({ where: { id: sessionId }, data: { lessonId: lessonId ?? null } });
}

// ── QR ──────────────────────────────────────────────────────────────────────────

/**
 * Short-lived signed QR for the classroom screen. The token carries the session's nonce,
 * which is created on start, so tokens can never be minted before the class is open.
 */
export async function issueSessionQr(db: Db, sessionId: string) {
  const s = await db.classSession.findUnique({ where: { id: sessionId }, select: { status: true, qrNonce: true } });
  if (!s) throw Errors.notFound("Session");
  if (s.status !== "IN_PROGRESS" || !s.qrNonce) throw Errors.conflict("Start the session to show the QR code.");

  const token = signToken<QrPayload>(QR_PURPOSE, { sid: sessionId, n: s.qrNonce }, QR_TTL_SECONDS);
  const url = `${env.APP_URL}/portal/check-in?t=${encodeURIComponent(token)}`;
  const svg = await QRCode.toString(url, { type: "svg", margin: 1, errorCorrectionLevel: "M" });

  return { svg, url, expiresAt: new Date(Date.now() + QR_TTL_SECONDS * 1000).toISOString() };
}

function readQrToken(token: string): QrPayload {
  const payload = verifyToken<QrPayload>(QR_PURPOSE, token);
  if (!payload) throw new AppError("UNAUTHORIZED", "Kode QR sudah kedaluwarsa. Silakan pindai ulang QR di kelas.");
  return payload;
}

/**
 * What the check-in page shows: the open session and which of the signed-in user's
 * children (or the student themself) are enrolled in it. Service connection — the
 * token and family link are the authorisation.
 */
export async function getCheckInContext(token: string, userId: string) {
  const { sid, n } = readQrToken(token);

  const session = await prisma.classSession.findUnique({
    where: { id: sid },
    select: {
      id: true,
      status: true,
      qrNonce: true,
      startsAt: true,
      batchId: true,
      branch: { select: { name: true, timezone: true } },
      batch: { select: { name: true, course: { select: { name: true } } } },
      attendance: { select: { studentId: true, status: true } },
    },
  });
  if (!session || session.status !== "IN_PROGRESS" || session.qrNonce !== n) {
    throw new AppError("CONFLICT", "Kelas ini sedang tidak membuka absensi.");
  }

  const students = await prisma.student.findMany({
    where: {
      deletedAt: null,
      OR: [{ userId }, { guardians: { some: { guardian: { userId } } } }],
      enrollments: { some: rosterWhere(session.batchId, session.startsAt, session.branch.timezone) },
    },
    select: { id: true, fullName: true, nickname: true },
  });

  const statusByStudent = new Map(session.attendance.map((a) => [a.studentId, a.status]));
  return {
    sessionId: session.id,
    courseName: session.batch.course.name,
    batchName: session.batch.name,
    branchName: session.branch.name,
    startsAt: session.startsAt.toISOString(),
    timeZone: session.branch.timezone,
    students: students.map((s) => ({ ...s, status: statusByStudent.get(s.id) ?? null })),
  };
}

export async function checkInWithQr(input: { token: string; studentId: string; userId: string }) {
  const context = await getCheckInContext(input.token, input.userId);
  const student = context.students.find((s) => s.id === input.studentId);
  if (!student) throw Errors.forbidden("Siswa ini tidak terdaftar di kelas ini.");
  if (student.status && PRESENT_STATUSES.includes(student.status)) {
    return { status: student.status, alreadyCheckedIn: true, name: student.nickname ?? student.fullName };
  }

  const late = Date.now() > new Date(context.startsAt).getTime() + LATE_AFTER_MINUTES * 60_000;
  const status: AttendanceStatusValue = late ? "LATE" : "PRESENT";

  await prisma.$transaction((tx) =>
    upsertAttendance(tx, { sessionId: context.sessionId, studentId: student.id, status, method: "QR_CODE", actorId: null }),
  );
  return { status, alreadyCheckedIn: false, name: student.nickname ?? student.fullName };
}

// ── Marking ─────────────────────────────────────────────────────────────────────

export async function upsertAttendance(
  db: Db,
  input: {
    sessionId: string;
    studentId: string;
    status: AttendanceStatusValue;
    method: "QR_CODE" | "TEACHER_PIN" | "MANUAL";
    actorId: string | null;
    /** Back-filled registers: the session start instead of "now". */
    checkInAt?: Date;
    note?: string | null;
  },
) {
  const session = await db.classSession.findUniqueOrThrow({
    where: { id: input.sessionId },
    select: { status: true, batchId: true, startsAt: true, branch: { select: { timezone: true } } },
  });
  if (session.status === "CANCELLED") throw Errors.conflict("This session is cancelled.");

  const [enrollment, existing] = await Promise.all([
    db.enrollment.findFirst({
      where: { ...rosterWhere(session.batchId, session.startsAt, session.branch.timezone), studentId: input.studentId },
      select: { id: true },
    }),
    db.attendance.findUnique({
      where: { sessionId_studentId: { sessionId: input.sessionId, studentId: input.studentId } },
      select: { id: true, checkInAt: true },
    }),
  ]);
  if (!enrollment && !existing) throw Errors.validation("This student is not on the class roster.");

  const present = PRESENT_STATUSES.includes(input.status);
  const checkInAt = present ? (existing?.checkInAt ?? input.checkInAt ?? new Date()) : null;
  const note = input.note === undefined ? {} : { note: input.note || null };

  if (existing) {
    await db.attendance.update({
      where: { id: existing.id },
      data: { status: input.status, method: input.method, checkInAt, recordedById: input.actorId, ...note },
    });
  } else {
    await db.attendance.create({
      data: {
        sessionId: input.sessionId,
        studentId: input.studentId,
        enrollmentId: enrollment?.id,
        status: input.status,
        method: input.method,
        checkInAt,
        recordedById: input.actorId,
        ...note,
      },
    });
  }
}

/** Teacher / manager marks a student. Opens a scheduled session on the first mark. */
export async function markAttendance(
  db: Db,
  input: {
    sessionId: string;
    studentId: string;
    status: AttendanceStatusValue;
    method: "TEACHER_PIN" | "MANUAL";
    actorId: string | null;
  },
) {
  const s = await db.classSession.findUnique({ where: { id: input.sessionId }, select: { status: true } });
  if (!s) throw Errors.notFound("Session");
  if (s.status === "COMPLETED") throw Errors.conflict("This session is already completed.");
  if (s.status === "SCHEDULED") await startSession(db, input.sessionId);
  await upsertAttendance(db, input);
}

// ── Completion ──────────────────────────────────────────────────────────────────

/**
 * Closes a session: unmarked roster students become ABSENT, the linked lesson is
 * completed for attendees, guardians of absent students are notified, and rule-based
 * badges are evaluated for attendees.
 */
export async function completeSession(
  tx: Db,
  input: {
    sessionId: string;
    actorId: string;
    /** false when closing an old session from a back-filled register: no late "absent" WhatsApps. */
    notifyAbsent?: boolean;
  },
) {
  const s = await tx.classSession.findUnique({
    where: { id: input.sessionId },
    select: {
      status: true,
      startsAt: true,
      batchId: true,
      branchId: true,
      lessonId: true,
      branch: { select: { timezone: true } },
      batch: { select: { course: { select: { name: true } } } },
    },
  });
  if (!s) throw Errors.notFound("Session");
  if (s.status === "COMPLETED" || s.status === "CANCELLED") throw Errors.conflict(`This session is ${s.status.toLowerCase()}.`);
  if (s.startsAt.getTime() > Date.now() + 15 * 60_000) throw Errors.validation("A session cannot be completed before it starts.");

  const tz = s.branch.timezone;
  const [roster, marked] = await Promise.all([
    tx.enrollment.findMany({ where: rosterWhere(s.batchId, s.startsAt, tz), select: { id: true, studentId: true } }),
    tx.attendance.findMany({ where: { sessionId: input.sessionId }, select: { studentId: true, status: true } }),
  ]);

  const markedIds = new Set(marked.map((m) => m.studentId));
  const unmarked = roster.filter((r) => !markedIds.has(r.studentId));
  if (unmarked.length > 0) {
    await tx.attendance.createMany({
      data: unmarked.map((r) => ({
        sessionId: input.sessionId,
        studentId: r.studentId,
        enrollmentId: r.id,
        status: "ABSENT" as const,
        method: "MANUAL" as const,
        recordedById: input.actorId,
      })),
      skipDuplicates: true,
    });
  }

  const done = await tx.classSession.updateMany({
    where: { id: input.sessionId, status: { in: ["SCHEDULED", "IN_PROGRESS"] } },
    data: { status: "COMPLETED", qrNonce: null },
  });
  if (done.count === 0) throw Errors.conflict("This session was just completed by someone else.");

  const attendedIds = marked.filter((m) => PRESENT_STATUSES.includes(m.status)).map((m) => m.studentId);
  const absentIds = [...marked.filter((m) => m.status === "ABSENT").map((m) => m.studentId), ...unmarked.map((u) => u.studentId)];

  if (s.lessonId && attendedIds.length > 0) {
    const now = new Date();
    await tx.lessonProgress.createMany({
      data: attendedIds.map((studentId) => ({ studentId, lessonId: s.lessonId!, status: "COMPLETED" as const, completedAt: now })),
      skipDuplicates: true,
    });
    await tx.lessonProgress.updateMany({
      where: { lessonId: s.lessonId, studentId: { in: attendedIds }, status: { not: "COMPLETED" } },
      data: { status: "COMPLETED", completedAt: now },
    });
  }

  if (absentIds.length > 0 && input.notifyAbsent !== false) {
    const links = await tx.studentGuardian.findMany({
      where: { studentId: { in: absentIds }, isPrimary: true, guardian: { whatsappOptIn: true } },
      select: { studentId: true, student: { select: { fullName: true } }, guardian: { select: { fullName: true, phone: true } } },
    });
    const jobs: EnqueueInput[] = links.map((l) => ({
      event: "STUDENT_ABSENT",
      channel: "WHATSAPP",
      recipient: l.guardian.phone,
      payload: {
        parentName: l.guardian.fullName,
        childName: l.student.fullName,
        courseName: s.batch.course.name,
        sessionDate: formatDate(s.startsAt, tz),
        sessionTime: `${formatTime(s.startsAt, tz)} ${timezoneLabel(tz)}`,
      },
      dedupeKey: `absent:${input.sessionId}:${l.studentId}`,
      branchId: s.branchId,
      entityType: "ClassSession",
      entityId: input.sessionId,
    }));
    await enqueueNotifications(tx, jobs);
  }

  const awards = await evaluateBadges(tx, attendedIds);
  await notifyBadgeAwards(tx, awards);

  return { attended: attendedIds.length, absent: absentIds.length, badgesAwarded: awards.length };
}

// ── Views ───────────────────────────────────────────────────────────────────────

export async function getSessionView(db: Db, sessionId: string) {
  const s = await db.classSession.findUnique({
    where: { id: sessionId },
    select: {
      id: true,
      batchId: true,
      branchId: true,
      teacherId: true,
      sessionNumber: true,
      startsAt: true,
      endsAt: true,
      status: true,
      lessonId: true,
      room: { select: { name: true } },
      branch: { select: { code: true, timezone: true } },
      teacher: { select: { user: { select: { fullName: true } } } },
      batch: {
        select: {
          id: true,
          code: true,
          name: true,
          course: {
            select: {
              name: true,
              modules: {
                orderBy: { sortOrder: "asc" },
                select: { title: true, lessons: { orderBy: { sortOrder: "asc" }, select: { id: true, title: true } } },
              },
            },
          },
          kitAssignments: { where: { returnedAt: null }, select: { studentId: true, kit: { select: { serialNumber: true } } } },
        },
      },
      attendance: { select: { studentId: true, status: true, method: true, checkInAt: true } },
    },
  });
  if (!s) return null;

  const enrollments = await db.enrollment.findMany({
    where: rosterWhere(s.batchId, s.startsAt, s.branch.timezone),
    orderBy: { student: { fullName: "asc" } },
    select: { student: { select: { id: true, fullName: true, nickname: true, studentCode: true } } },
  });

  const attendanceBy = new Map(s.attendance.map((a) => [a.studentId, a]));
  const kitBy = new Map(s.batch.kitAssignments.map((k) => [k.studentId, k.kit.serialNumber]));

  return {
    id: s.id,
    batchId: s.batchId,
    branchId: s.branchId,
    teacherId: s.teacherId,
    sessionNumber: s.sessionNumber,
    startsAt: s.startsAt.toISOString(),
    endsAt: s.endsAt.toISOString(),
    status: s.status,
    lessonId: s.lessonId,
    roomName: s.room.name,
    branchCode: s.branch.code,
    timeZone: s.branch.timezone,
    teacherName: s.teacher.user.fullName,
    batchCode: s.batch.code,
    batchName: s.batch.name,
    courseName: s.batch.course.name,
    lessons: s.batch.course.modules.flatMap((m) => m.lessons.map((l) => ({ id: l.id, title: `${m.title} · ${l.title}` }))),
    roster: enrollments.map(({ student }) => {
      const a = attendanceBy.get(student.id);
      return {
        studentId: student.id,
        name: student.nickname ? `${student.fullName} (${student.nickname})` : student.fullName,
        code: student.studentCode,
        kit: kitBy.get(student.id) ?? null,
        status: a?.status ?? null,
        method: a?.method ?? null,
        checkInAt: a?.checkInAt?.toISOString() ?? null,
      };
    }),
  };
}

export type SessionView = NonNullable<Awaited<ReturnType<typeof getSessionView>>>;

/** A teacher's non-cancelled sessions in [from, to). */
export async function listTeacherSessions(db: Db, opts: { teacherId: string; from: Date; to: Date; branchId?: string }) {
  return db.classSession.findMany({
    where: {
      teacherId: opts.teacherId,
      status: { not: "CANCELLED" },
      startsAt: { gte: opts.from, lt: opts.to },
      ...(opts.branchId ? { branchId: opts.branchId } : {}),
    },
    orderBy: { startsAt: "asc" },
    select: {
      id: true,
      startsAt: true,
      endsAt: true,
      status: true,
      room: { select: { name: true } },
      branch: { select: { code: true, timezone: true } },
      lesson: { select: { title: true } },
      batch: { select: { id: true, code: true, name: true, course: { select: { name: true } } } },
      _count: { select: { attendance: { where: { status: { in: ["PRESENT", "LATE"] } } } } },
    },
  });
}
