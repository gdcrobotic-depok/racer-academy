import "server-only";
import type { Db } from "@/lib/db/prisma";
import type { AttendanceStatusValue } from "@/lib/constants/operations";
import { addDaysToKey, dateKeyInZone } from "@/lib/utils/dates";
import { Errors } from "@/lib/utils/errors";
import type { AttendanceRegisterInput } from "@/lib/validations/people";
import { completeSession, getSessionView, upsertAttendance } from "./attendance.service";

/**
 * Office attendance register (branch managers): mark a whole class at once, including
 * sessions that already ended (paper registers) and corrections of completed sessions.
 * The live classroom flow (start → QR / PIN → complete) is unchanged.
 */

const PRESENT: AttendanceStatusValue[] = ["PRESENT", "LATE"];

export async function recordAttendanceRegister(tx: Db, input: AttendanceRegisterInput & { actorId: string }) {
  const s = await tx.classSession.findUnique({
    where: { id: input.sessionId },
    select: { status: true, startsAt: true, endsAt: true, lessonId: true },
  });
  if (!s) throw Errors.notFound("Session");
  if (s.status === "CANCELLED") throw Errors.conflict("This session is cancelled.");
  if (s.startsAt.getTime() > Date.now() + 30 * 60_000) throw Errors.validation("Attendance can't be recorded for a session that hasn't started.");

  const before = s.status === "COMPLETED"
    ? new Map((await tx.attendance.findMany({ where: { sessionId: input.sessionId }, select: { studentId: true, status: true } })).map((a) => [a.studentId, a.status]))
    : null;
  const ended = s.endsAt.getTime() < Date.now();

  for (const e of input.entries) {
    await upsertAttendance(tx, {
      sessionId: input.sessionId,
      studentId: e.studentId,
      status: e.status,
      method: "MANUAL",
      actorId: input.actorId,
      checkInAt: ended ? s.startsAt : undefined,
      note: e.note,
    });
  }

  // Correcting a completed session: students now marked present get the session's lesson.
  if (before && s.lessonId) {
    const nowPresent = input.entries.filter((e) => PRESENT.includes(e.status) && !PRESENT.includes((before.get(e.studentId) ?? "ABSENT") as AttendanceStatusValue));
    for (const e of nowPresent) {
      await tx.lessonProgress.upsert({
        where: { studentId_lessonId: { studentId: e.studentId, lessonId: s.lessonId } },
        update: { status: "COMPLETED", completedAt: new Date() },
        create: { studentId: e.studentId, lessonId: s.lessonId, status: "COMPLETED", completedAt: new Date() },
      });
    }
  }

  if (input.complete && (s.status === "SCHEDULED" || s.status === "IN_PROGRESS")) {
    // Only notify parents about absences on the day itself; back-filled registers stay quiet.
    const recent = Date.now() - s.startsAt.getTime() < 24 * 3_600_000;
    return { completed: true, ...(await completeSession(tx, { sessionId: input.sessionId, actorId: input.actorId, notifyAbsent: recent })) };
  }
  return { completed: false, attended: input.entries.filter((e) => PRESENT.includes(e.status)).length, absent: 0, badgesAwarded: 0 };
}

/** Every non-cancelled session on `date` (branch-local) in scope, with its roster and marks. */
export async function attendanceDay(db: Db, opts: { branchIds?: string[]; date: string }) {
  const sessions = await db.classSession.findMany({
    where: {
      ...(opts.branchIds ? { branchId: { in: opts.branchIds } } : {}),
      status: { not: "CANCELLED" },
      // ±1 day covers every Indonesian time zone; filtered by branch-local date below.
      startsAt: { gte: new Date(`${addDaysToKey(opts.date, -1)}T00:00:00Z`), lt: new Date(`${addDaysToKey(opts.date, 2)}T00:00:00Z`) },
    },
    orderBy: { startsAt: "asc" },
    select: { id: true, startsAt: true, branch: { select: { timezone: true } } },
  });
  const today = sessions.filter((s) => dateKeyInZone(s.startsAt, s.branch.timezone) === opts.date);
  const views = [];
  for (const s of today) {
    const v = await getSessionView(db, s.id);
    if (v) views.push(v);
  }
  return views;
}

/** Per-student attendance counts and rate over a period (completed sessions only). */
export async function attendanceSummary(db: Db, opts: { branchIds?: string[]; from: string; to: string; batchId?: string }) {
  const rows = await db.attendance.findMany({
    where: {
      session: {
        status: "COMPLETED",
        ...(opts.branchIds ? { branchId: { in: opts.branchIds } } : {}),
        ...(opts.batchId ? { batchId: opts.batchId } : {}),
        startsAt: { gte: new Date(`${opts.from}T00:00:00Z`), lt: new Date(`${addDaysToKey(opts.to, 1)}T00:00:00Z`) },
      },
    },
    select: {
      status: true,
      student: { select: { id: true, fullName: true, studentCode: true } },
      session: { select: { batch: { select: { id: true, code: true, course: { select: { name: true } } } } } },
    },
  });

  type Row = {
    studentId: string;
    name: string;
    code: string;
    batchCode: string;
    courseName: string;
    PRESENT: number;
    LATE: number;
    ABSENT: number;
    EXCUSED: number;
  };
  const byKey = new Map<string, Row>();
  for (const r of rows) {
    const key = `${r.student.id}:${r.session.batch.id}`;
    const row =
      byKey.get(key) ??
      ({
        studentId: r.student.id,
        name: r.student.fullName,
        code: r.student.studentCode,
        batchCode: r.session.batch.code,
        courseName: r.session.batch.course.name,
        PRESENT: 0,
        LATE: 0,
        ABSENT: 0,
        EXCUSED: 0,
      } satisfies Row);
    row[r.status as AttendanceStatusValue] += 1;
    byKey.set(key, row);
  }
  return [...byKey.values()]
    .map((r) => {
      const counted = r.PRESENT + r.LATE + r.ABSENT; // excused absences don't count against the rate
      return { ...r, sessions: counted + r.EXCUSED, rate: counted ? (r.PRESENT + r.LATE) / counted : null };
    })
    .sort((a, b) => (a.rate ?? 1) - (b.rate ?? 1) || a.name.localeCompare(b.name));
}
