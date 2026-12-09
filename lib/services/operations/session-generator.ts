import "server-only";
import type { Db } from "@/lib/db/prisma";
import { addDaysToKey, dateKeyInZone } from "@/lib/utils/dates";
import { Errors } from "@/lib/utils/errors";
import { buildSlotCandidates, overlaps, type Interval } from "@/lib/services/crm/slot-math";

/** @db.Date columns arrive as UTC-midnight Dates. */
const dateKeyOf = (d: Date) => d.toISOString().slice(0, 10);
const maxKey = (a: string, b: string) => (a > b ? a : b);
const minKey = (a: string, b: string) => (a < b ? a : b);

export interface GenerationConflict {
  startsAt: string;
  reason: string;
}

/**
 * Materialises ClassSession rows from the batch's weekly ClassSchedule rules for the next
 * `weeks` weeks (bounded by the batch dates and course.totalSessions). Idempotent: times
 * that already have a session (including cancelled ones) are never recreated. Clashes with
 * other classes or trial slots for the same room or teacher are skipped and reported.
 * Sessions are linked to lessons in curriculum order.
 */
export async function generateSessionsForBatch(db: Db, batchId: string, weeks: number) {
  const batch = await db.classBatch.findUnique({
    where: { id: batchId },
    select: {
      status: true,
      startDate: true,
      endDate: true,
      branchId: true,
      primaryTeacherId: true,
      defaultRoomId: true,
      schoolContract: { select: { plannedSessions: true } },
      branch: { select: { timezone: true } },
      course: {
        select: {
          totalSessions: true,
          modules: {
            orderBy: { sortOrder: "asc" },
            select: { lessons: { orderBy: { sortOrder: "asc" }, select: { id: true } } },
          },
        },
      },
      schedules: {
        select: { dayOfWeek: true, startMinute: true, endMinute: true, roomId: true, effectiveFrom: true, effectiveTo: true },
      },
      sessions: { select: { startsAt: true, sessionNumber: true, status: true } },
    },
  });
  if (!batch) throw Errors.notFound("Batch");

  const conflicts: GenerationConflict[] = [];
  if (batch.status === "COMPLETED" || batch.status === "CANCELLED") return { created: 0, conflicts };

  const tz = batch.branch.timezone;
  const now = new Date();
  const today = dateKeyInZone(now, tz);
  const from = maxKey(dateKeyOf(batch.startDate), today);
  let to = addDaysToKey(today, weeks * 7);
  if (batch.endDate) to = minKey(to, dateKeyOf(batch.endDate));
  if (from > to) return { created: 0, conflicts };

  type Candidate = Interval & { roomId: string };
  const candidates: Candidate[] = [];
  for (const rule of batch.schedules) {
    const ruleFrom = maxKey(from, dateKeyOf(rule.effectiveFrom));
    const ruleTo = rule.effectiveTo ? minKey(to, dateKeyOf(rule.effectiveTo)) : to;
    if (ruleFrom > ruleTo) continue;

    const roomId = rule.roomId ?? batch.defaultRoomId;
    const occurrences = buildSlotCandidates({
      fromDate: ruleFrom,
      toDate: ruleTo,
      windows: [rule],
      durationMinutes: rule.endMinute - rule.startMinute,
      breakMinutes: 0,
      timeZone: tz,
      notBefore: now,
    });
    for (const o of occurrences) {
      if (!roomId) conflicts.push({ startsAt: o.startsAt.toISOString(), reason: "No room set for this time" });
      else candidates.push({ ...o, roomId });
    }
  }
  candidates.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());

  const existing = new Set(batch.sessions.map((s) => s.startsAt.getTime()));
  const activeCount = batch.sessions.filter((s) => s.status !== "CANCELLED").length;
  let fresh = candidates.filter((c) => !existing.has(c.startsAt.getTime()));
  // School programmes run for the contract term (optionally capped by its planned sessions);
  // regular batches stop at the course length.
  const cap = batch.schoolContract ? batch.schoolContract.plannedSessions : batch.course.totalSessions;
  if (cap) fresh = fresh.slice(0, Math.max(0, cap - activeCount));
  if (fresh.length === 0) return { created: 0, conflicts };

  const rangeStart = fresh[0]!.startsAt;
  const rangeEnd = fresh[fresh.length - 1]!.endsAt;
  const roomIds = [...new Set(fresh.map((c) => c.roomId))];
  const teacherId = batch.primaryTeacherId;
  const window = { startsAt: { lt: rangeEnd }, endsAt: { gt: rangeStart } };

  const [busySessions, busySlots] = await Promise.all([
    db.classSession.findMany({
      where: {
        batchId: { not: batchId },
        status: { not: "CANCELLED" },
        ...window,
        OR: [{ roomId: { in: roomIds } }, { teacherId }],
      },
      select: { startsAt: true, endsAt: true, roomId: true, teacherId: true },
    }),
    db.trialSlot.findMany({
      where: { cancelledAt: null, ...window, OR: [{ roomId: { in: roomIds } }, { teacherId }] },
      select: { startsAt: true, endsAt: true, roomId: true, teacherId: true },
    }),
  ]);
  const busy = [...busySessions, ...busySlots];

  const accepted: Candidate[] = [];
  for (const c of fresh) {
    const clash = busy.find((b) => overlaps(b, c) && (b.roomId === c.roomId || b.teacherId === teacherId));
    if (clash) {
      conflicts.push({
        startsAt: c.startsAt.toISOString(),
        reason: clash.teacherId === teacherId ? "Teacher is busy" : "Room is busy",
      });
    } else if (accepted.some((a) => overlaps(a, c))) {
      conflicts.push({ startsAt: c.startsAt.toISOString(), reason: "Overlaps another weekly time of this batch" });
    } else {
      accepted.push(c);
    }
  }
  if (accepted.length === 0) return { created: 0, conflicts };

  const lessons = batch.course.modules.flatMap((m) => m.lessons.map((l) => l.id));
  const nextNumber = Math.max(0, ...batch.sessions.map((s) => s.sessionNumber)) + 1;

  const { count } = await db.classSession.createMany({
    data: accepted.map((c, i) => ({
      batchId,
      branchId: batch.branchId,
      roomId: c.roomId,
      teacherId,
      startsAt: c.startsAt,
      endsAt: c.endsAt,
      sessionNumber: nextNumber + i,
      lessonId: lessons[activeCount + i] ?? null,
    })),
  });

  return { created: count, conflicts };
}
