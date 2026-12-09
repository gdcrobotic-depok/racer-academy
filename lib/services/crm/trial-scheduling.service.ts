import "server-only";
import type { Db } from "@/lib/db/prisma";
import { env } from "@/lib/env";
import { ACTIVE_TRIAL_STATUSES } from "@/lib/constants/crm";
import { formatDate, formatTime, timezoneLabel, zonedTimeToUtc } from "@/lib/utils/dates";
import { AppError, Errors } from "@/lib/utils/errors";
import type { GenerateSlotsInput, TrialOutcomeInput, UpdateSlotInput } from "@/lib/validations/trial";
import { cancelQueuedNotifications, enqueueNotifications } from "@/lib/services/notifications/outbox.service";
import type { EnqueueInput, NotificationEventValue, TemplateVars } from "@/lib/services/notifications/types";
import { transitionLead } from "./lead.service";
import { buildSlotCandidates, removeConflicts, type Interval } from "./slot-math";

const ENTITY = "TrialBooking";
const MAX_SLOTS_PER_RUN = 500;
const REMINDER_EVENTS: NotificationEventValue[] = ["TRIAL_REMINDER_24H", "TRIAL_REMINDER_2H"];

// ═════════════════════════════════════════════════════════════════════════════
// Slot generation (staff)
// ═════════════════════════════════════════════════════════════════════════════

/**
 * Turns the teacher's weekly availability into bookable trial slots.
 * Capacity = min(requested or teacher default, room capacity, kits of the type in the branch).
 * Times already used by the teacher or room (trial slots or class sessions) are skipped;
 * the DB exclusion constraints are the final guard against races.
 */
export async function generateTrialSlots(db: Db, input: GenerateSlotsInput) {
  const [branch, teacher, room, availability] = await Promise.all([
    db.branch.findFirst({ where: { id: input.branchId, isActive: true }, select: { timezone: true } }),
    db.teacherProfile.findFirst({
      where: { id: input.teacherId, isActive: true },
      select: { userId: true, maxStudentsPerSlot: true },
    }),
    db.room.findFirst({ where: { id: input.roomId, branchId: input.branchId, isActive: true }, select: { capacity: true } }),
    db.teacherAvailability.findMany({
      where: { teacherId: input.teacherId, branchId: input.branchId },
      select: { dayOfWeek: true, startMinute: true, endMinute: true },
    }),
  ]);

  if (!branch) throw Errors.notFound("Branch");
  if (!teacher) throw Errors.notFound("Teacher");
  if (!room) throw Errors.validation("Room not found in this branch", { roomId: ["Pick a room in this branch"] });

  const teachesHere = await db.userRole.findFirst({
    where: { userId: teacher.userId, role: "TEACHER", branchId: input.branchId },
    select: { id: true },
  });
  if (!teachesHere) {
    throw Errors.validation("This teacher is not assigned to the branch", { teacherId: ["Not a teacher at this branch"] });
  }
  if (availability.length === 0) {
    throw Errors.validation("This teacher has no weekly availability at this branch yet", {
      teacherId: ["Set availability first"],
    });
  }

  let capacity = Math.min(input.capacity ?? teacher.maxStudentsPerSlot, room.capacity);
  if (input.kitTypeId) {
    const kits = await db.kit.count({
      where: { branchId: input.branchId, kitTypeId: input.kitTypeId, status: "AVAILABLE" },
    });
    capacity = Math.min(capacity, kits);
    if (capacity < 1) {
      throw Errors.validation("No available kits of this type at the branch", { kitTypeId: ["No kits available"] });
    }
  }

  const candidates = buildSlotCandidates({
    fromDate: input.fromDate,
    toDate: input.toDate,
    windows: availability,
    durationMinutes: input.durationMinutes,
    breakMinutes: input.breakMinutes,
    timeZone: branch.timezone,
    notBefore: new Date(),
  });
  if (candidates.length === 0) return { created: 0, skipped: 0 };
  if (candidates.length > MAX_SLOTS_PER_RUN) {
    throw Errors.validation(`That would create ${candidates.length} slots; shorten the date range.`);
  }

  const rangeStart = candidates[0]!.startsAt;
  const rangeEnd = candidates[candidates.length - 1]!.endsAt;
  const window = { startsAt: { lt: rangeEnd }, endsAt: { gt: rangeStart } };

  const [busySlots, busySessions] = await Promise.all([
    db.trialSlot.findMany({
      where: { cancelledAt: null, ...window, OR: [{ teacherId: input.teacherId }, { roomId: input.roomId }] },
      select: { startsAt: true, endsAt: true },
    }),
    db.classSession.findMany({
      where: {
        status: { not: "CANCELLED" },
        ...window,
        OR: [{ teacherId: input.teacherId }, { roomId: input.roomId }],
      },
      select: { startsAt: true, endsAt: true },
    }),
  ]);

  const free: Interval[] = removeConflicts(candidates, [...busySlots, ...busySessions]);

  const { count } = await db.trialSlot.createMany({
    data: free.map((s) => ({
      branchId: input.branchId,
      teacherId: input.teacherId,
      roomId: input.roomId,
      courseId: input.courseId ?? null,
      kitTypeId: input.kitTypeId ?? null,
      startsAt: s.startsAt,
      endsAt: s.endsAt,
      capacity,
    })),
  });

  return { created: count, skipped: candidates.length - count };
}

/** Soft-cancels an empty slot. Slots with bookings must have their bookings moved first. */
export async function cancelTrialSlot(db: Db, slotId: string) {
  const res = await db.trialSlot.updateMany({
    where: { id: slotId, cancelledAt: null, bookedCount: 0 },
    data: { cancelledAt: new Date(), isPublished: false },
  });
  if (res.count === 1) return;

  const slot = await db.trialSlot.findUnique({ where: { id: slotId }, select: { cancelledAt: true } });
  if (!slot) throw Errors.notFound("Slot");
  if (slot.cancelledAt) return;
  throw Errors.conflict("This slot has bookings. Reschedule or cancel them before closing the slot.");
}

/**
 * Edits one open slot. A slot that already has bookings keeps its time, teacher, room
 * and kit type (parents were told those); only seats, course and publishing can change.
 * Must run inside a transaction: the slot row is locked so a booking cannot slip in
 * between the checks and the update.
 */
export async function updateTrialSlot(db: Db, input: UpdateSlotInput) {
  const locked = await db.$queryRaw<{ id: string }[]>`
    select id from trial_slots where id = ${input.slotId}::uuid for update`;
  if (!locked[0]) throw Errors.notFound("Slot");

  const slot = await db.trialSlot.findUniqueOrThrow({
    where: { id: input.slotId },
    select: {
      branchId: true,
      teacherId: true,
      roomId: true,
      kitTypeId: true,
      startsAt: true,
      endsAt: true,
      bookedCount: true,
      cancelledAt: true,
      branch: { select: { timezone: true } },
    },
  });
  if (slot.cancelledAt) throw Errors.conflict("This slot was closed and can no longer be edited.");

  const [h, m] = input.startTime.split(":").map(Number) as [number, number];
  const startsAt = zonedTimeToUtc(input.date, h * 60 + m, slot.branch.timezone);
  const endsAt = new Date(startsAt.getTime() + input.durationMinutes * 60_000);
  const kitTypeId = input.kitTypeId ?? null;

  const timeChanged = startsAt.getTime() !== slot.startsAt.getTime() || endsAt.getTime() !== slot.endsAt.getTime();
  const lockedFieldsChanged =
    timeChanged || input.teacherId !== slot.teacherId || input.roomId !== slot.roomId || kitTypeId !== slot.kitTypeId;

  if (slot.bookedCount > 0 && lockedFieldsChanged) {
    throw Errors.conflict(
      "This slot has bookings, so its time, teacher, room and kit type are fixed. Reschedule the bookings first, or change only seats, course and publishing.",
    );
  }
  if (timeChanged && startsAt.getTime() <= Date.now()) {
    throw Errors.validation("The new time is in the past", { startTime: ["Pick a future time"] });
  }
  if (input.capacity < slot.bookedCount) {
    throw Errors.validation(`${slot.bookedCount} seats are already booked`, {
      capacity: [`At least ${slot.bookedCount}`],
    });
  }

  const [teacher, room] = await Promise.all([
    db.teacherProfile.findFirst({ where: { id: input.teacherId, isActive: true }, select: { userId: true } }),
    db.room.findFirst({
      where: { id: input.roomId, branchId: slot.branchId, isActive: true },
      select: { capacity: true },
    }),
  ]);
  if (!teacher) throw Errors.validation("Teacher not found", { teacherId: ["Pick an active teacher"] });
  if (!room) throw Errors.validation("Room not found in this branch", { roomId: ["Pick a room in this branch"] });

  if (input.teacherId !== slot.teacherId) {
    const teachesHere = await db.userRole.findFirst({
      where: { userId: teacher.userId, role: "TEACHER", branchId: slot.branchId },
      select: { id: true },
    });
    if (!teachesHere) {
      throw Errors.validation("This teacher is not assigned to the branch", { teacherId: ["Not a teacher at this branch"] });
    }
  }

  if (input.capacity > room.capacity) {
    throw Errors.validation(`The room holds ${room.capacity}`, { capacity: [`At most ${room.capacity} for this room`] });
  }
  if (kitTypeId) {
    const kits = await db.kit.count({ where: { branchId: slot.branchId, kitTypeId, status: "AVAILABLE" } });
    if (input.capacity > kits) {
      throw Errors.validation(`Only ${kits} kits of this type are available`, {
        capacity: [kits < 1 ? "No kits of this type available" : `At most ${kits} (available kits)`],
      });
    }
  }

  if (lockedFieldsChanged) {
    const window = { startsAt: { lt: endsAt }, endsAt: { gt: startsAt } };
    const who = { OR: [{ teacherId: input.teacherId }, { roomId: input.roomId }] };
    const [clashSlot, clashSession] = await Promise.all([
      db.trialSlot.findFirst({ where: { id: { not: input.slotId }, cancelledAt: null, ...window, ...who }, select: { id: true } }),
      db.classSession.findFirst({ where: { status: { not: "CANCELLED" }, ...window, ...who }, select: { id: true } }),
    ]);
    if (clashSlot || clashSession) {
      throw Errors.conflict(
        `That time clashes with ${clashSession ? "a class session" : "another trial slot"} for the same teacher or room.`,
      );
    }
  }

  await db.trialSlot.update({
    where: { id: input.slotId },
    data: {
      teacherId: input.teacherId,
      roomId: input.roomId,
      courseId: input.courseId ?? null,
      kitTypeId,
      startsAt,
      endsAt,
      capacity: input.capacity,
      isPublished: input.isPublished,
    },
  });
}

// ═════════════════════════════════════════════════════════════════════════════
// Availability (public + staff)
// ═════════════════════════════════════════════════════════════════════════════

export interface AvailableSlotDto {
  id: string;
  startsAt: string;
  endsAt: string;
  seatsLeft: number;
  courseName: string | null;
}

export async function listAvailableSlots(
  db: Db,
  opts: { branchId: string; courseId?: string | null; minLeadMinutes: number; days?: number },
): Promise<AvailableSlotDto[]> {
  const now = Date.now();
  const slots = await db.trialSlot.findMany({
    where: {
      branchId: opts.branchId,
      isPublished: true,
      cancelledAt: null,
      startsAt: { gt: new Date(now + opts.minLeadMinutes * 60_000), lt: new Date(now + (opts.days ?? 21) * 86_400_000) },
      ...(opts.courseId ? { OR: [{ courseId: null }, { courseId: opts.courseId }] } : {}),
    },
    orderBy: { startsAt: "asc" },
    take: 400,
    select: {
      id: true,
      startsAt: true,
      endsAt: true,
      capacity: true,
      bookedCount: true,
      course: { select: { name: true } },
    },
  });

  return slots
    .filter((s) => s.bookedCount < s.capacity)
    .map((s) => ({
      id: s.id,
      startsAt: s.startsAt.toISOString(),
      endsAt: s.endsAt.toISOString(),
      seatsLeft: s.capacity - s.bookedCount,
      courseName: s.course?.name ?? null,
    }));
}

export async function listUpcomingSlotsForStaff(db: Db, branchFilter: { branchId?: { in: string[] } }, days = 21) {
  return db.trialSlot.findMany({
    where: {
      ...branchFilter,
      cancelledAt: null,
      endsAt: { gt: new Date() },
      startsAt: { lt: new Date(Date.now() + days * 86_400_000) },
    },
    orderBy: { startsAt: "asc" },
    take: 300,
    select: {
      id: true,
      startsAt: true,
      endsAt: true,
      capacity: true,
      bookedCount: true,
      isPublished: true,
      teacherId: true,
      roomId: true,
      courseId: true,
      kitTypeId: true,
      branchId: true,
      branch: { select: { code: true, timezone: true } },
      room: { select: { name: true } },
      course: { select: { name: true } },
      kitType: { select: { name: true } },
      teacher: { select: { user: { select: { fullName: true } } } },
    },
  });
}

// ═════════════════════════════════════════════════════════════════════════════
// Booking
// ═════════════════════════════════════════════════════════════════════════════

interface ReservedSlot {
  id: string;
  branchId: string;
  kitTypeId: string | null;
  startsAt: Date;
  endsAt: Date;
}

/**
 * Atomically takes one seat. The conditional UPDATE is the concurrency control:
 * two parents racing for the last seat cannot both match `booked_count < capacity`.
 */
async function reserveSeat(tx: Db, slotId: string, minLeadMinutes: number): Promise<ReservedSlot> {
  const cutoff = new Date(Date.now() + minLeadMinutes * 60_000);
  const rows = await tx.$queryRaw<ReservedSlot[]>`
    update trial_slots
       set booked_count = booked_count + 1
     where id = ${slotId}::uuid
       and cancelled_at is null
       and is_published
       and booked_count < capacity
       and starts_at > ${cutoff}::timestamptz
    returning id, branch_id as "branchId", kit_type_id as "kitTypeId", starts_at as "startsAt", ends_at as "endsAt"`;

  const slot = rows[0];
  if (!slot) {
    throw new AppError("CONFLICT", "Jadwal ini baru saja penuh atau sudah tidak tersedia. Silakan pilih jadwal lain.");
  }
  return slot;
}

async function releaseSeat(tx: Db, slotId: string) {
  await tx.$executeRaw`update trial_slots set booked_count = booked_count - 1 where id = ${slotId}::uuid and booked_count > 0`;
}

/**
 * Picks a free kit of the slot's type: not on a long-term assignment and not reserved by
 * another active trial overlapping this time. SKIP LOCKED lets concurrent bookings each
 * grab a different kit instead of waiting on (or double-taking) the same one.
 */
async function reserveKit(tx: Db, slot: ReservedSlot): Promise<string> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    select k.id
      from kits k
     where k.branch_id = ${slot.branchId}::uuid
       and k.kit_type_id = ${slot.kitTypeId}::uuid
       and k.status = 'AVAILABLE'
       and not exists (select 1 from kit_assignments ka where ka.kit_id = k.id and ka.returned_at is null)
       and not exists (
             select 1
               from trial_bookings tb
               join trial_slots ts on ts.id = tb.slot_id
              where tb.kit_id = k.id
                and tb.status in ('BOOKED', 'CONFIRMED')
                and tstzrange(ts.starts_at, ts.ends_at, '[)')
                    && tstzrange(${slot.startsAt}::timestamptz, ${slot.endsAt}::timestamptz, '[)'))
     order by k.last_maintenance_at desc nulls last, k.serial_number
     limit 1
       for update of k skip locked`;

  const kit = rows[0];
  if (!kit) throw new AppError("CONFLICT", "Kit untuk jadwal ini sedang tidak tersedia. Silakan pilih jadwal lain.");
  return kit.id;
}

export interface BookTrialInput {
  leadId: string;
  slotId: string;
  actorId: string | null;
  /** 0 for staff bookings; PUBLIC_MIN_BOOKING_LEAD_MINUTES for the website. */
  minLeadMinutes: number;
  rescheduledFromId?: string;
}

/** Must run inside a transaction. */
export async function bookTrial(tx: Db, input: BookTrialInput) {
  // Lock the lead row: serialises double-clicks / two tabs booking for the same lead.
  const leads = await tx.$queryRaw<{ status: string; branchId: string }[]>`
    select status::text as status, branch_id as "branchId" from leads where id = ${input.leadId}::uuid for update`;
  const lead = leads[0];
  if (!lead) throw Errors.notFound("Lead");

  if (!input.rescheduledFromId) {
    if (lead.status === "TRIAL_BOOKED") {
      throw Errors.conflict("Sudah ada jadwal Free Trial aktif untuk anak ini. Cek WhatsApp Anda atau hubungi kami.");
    }
    if (lead.status !== "NEW" && lead.status !== "ATTENDED") {
      throw Errors.conflict(`A trial cannot be booked for a lead that is ${lead.status}.`);
    }
  }

  const slot = await reserveSeat(tx, input.slotId, input.minLeadMinutes);
  if (slot.branchId !== lead.branchId) {
    throw Errors.validation("This slot belongs to a different branch than the lead.");
  }

  const kitId = slot.kitTypeId ? await reserveKit(tx, slot) : null;

  const booking = await tx.trialBooking.create({
    data: {
      leadId: input.leadId,
      slotId: slot.id,
      kitId,
      status: "BOOKED",
      rescheduledFromId: input.rescheduledFromId,
    },
    select: { id: true, publicToken: true },
  });

  if (input.rescheduledFromId) {
    await tx.leadActivity.create({
      data: { leadId: input.leadId, type: "TRIAL_RESCHEDULED", actorId: input.actorId, content: "Trial moved to a new slot." },
    });
  } else {
    await transitionLead(tx, {
      leadId: input.leadId,
      to: "TRIAL_BOOKED",
      actorId: input.actorId,
      activityType: "TRIAL_BOOKED",
    });
  }

  await scheduleTrialNotifications(tx, booking.id);

  return { bookingId: booking.id, publicToken: booking.publicToken, startsAt: slot.startsAt };
}

/** Frees the seat, cancels pending reminders. Returns the booking's lead. */
async function releaseBooking(
  tx: Db,
  bookingId: string,
  status: "CANCELLED" | "RESCHEDULED",
  reason: string | null,
) {
  const booking = await tx.trialBooking.findUnique({
    where: { id: bookingId },
    select: { slotId: true, leadId: true, status: true },
  });
  if (!booking) throw Errors.notFound("Trial booking");

  const res = await tx.trialBooking.updateMany({
    where: { id: bookingId, status: { in: [...ACTIVE_TRIAL_STATUSES] } },
    data: { status, cancelledAt: new Date(), cancelReason: reason },
  });
  if (res.count === 0) throw Errors.conflict(`This booking is already ${booking.status.toLowerCase()}.`);

  await releaseSeat(tx, booking.slotId);
  await cancelQueuedNotifications(tx, ENTITY, bookingId);
  return booking;
}

export async function cancelTrialBooking(tx: Db, input: { bookingId: string; reason: string; actorId: string | null }) {
  const booking = await releaseBooking(tx, input.bookingId, "CANCELLED", input.reason);

  const lead = await tx.lead.findUnique({ where: { id: booking.leadId }, select: { status: true } });
  if (lead?.status === "TRIAL_BOOKED") {
    await transitionLead(tx, {
      leadId: booking.leadId,
      to: "NEW",
      actorId: input.actorId,
      reason: input.reason,
      activityType: "TRIAL_CANCELLED",
    });
  } else {
    await tx.leadActivity.create({
      data: { leadId: booking.leadId, type: "TRIAL_CANCELLED", actorId: input.actorId, content: input.reason },
    });
  }
}

export async function rescheduleTrialBooking(
  tx: Db,
  input: { bookingId: string; newSlotId: string; actorId: string | null },
) {
  const old = await releaseBooking(tx, input.bookingId, "RESCHEDULED", "Rescheduled");
  return bookTrial(tx, {
    leadId: old.leadId,
    slotId: input.newSlotId,
    actorId: input.actorId,
    minLeadMinutes: 0,
    rescheduledFromId: input.bookingId,
  });
}

// ═════════════════════════════════════════════════════════════════════════════
// Outcome (teacher / manager)
// ═════════════════════════════════════════════════════════════════════════════

/** Outcomes can be recorded from 30 minutes before the start onwards. */
const OUTCOME_EARLIEST_MINUTES = 30;

export async function getBookingAccessInfo(db: Db, bookingId: string) {
  const booking = await db.trialBooking.findUnique({
    where: { id: bookingId },
    select: { slot: { select: { branchId: true, teacherId: true } } },
  });
  if (!booking) throw Errors.notFound("Trial booking");
  return booking.slot;
}

export async function recordTrialOutcome(tx: Db, input: TrialOutcomeInput & { actorId: string }) {
  const booking = await tx.trialBooking.findUnique({
    where: { id: input.bookingId },
    select: { leadId: true, status: true, slot: { select: { startsAt: true } } },
  });
  if (!booking) throw Errors.notFound("Trial booking");

  if (booking.slot.startsAt.getTime() > Date.now() + OUTCOME_EARLIEST_MINUTES * 60_000) {
    throw Errors.validation("The outcome can be recorded once the trial is about to start.");
  }

  const now = new Date();
  const res = await tx.trialBooking.updateMany({
    where: { id: input.bookingId, status: { in: [...ACTIVE_TRIAL_STATUSES] } },
    data: input.attended
      ? {
          status: "ATTENDED",
          attendedAt: now,
          teacherFeedback: input.feedback,
          recommendedCourseId: input.recommendedCourseId ?? null,
          skillAssessment: input.skillAssessment,
        }
      : { status: "NO_SHOW", teacherFeedback: input.feedback },
  });
  if (res.count === 0) throw Errors.conflict(`The outcome was already recorded (${booking.status}).`);

  await cancelQueuedNotifications(tx, ENTITY, input.bookingId, REMINDER_EVENTS);

  const lead = await tx.lead.findUnique({ where: { id: booking.leadId }, select: { status: true } });
  if (lead?.status === "TRIAL_BOOKED") {
    await transitionLead(tx, {
      leadId: booking.leadId,
      to: input.attended ? "ATTENDED" : "NEW",
      actorId: input.actorId,
      reason: input.attended ? input.feedback : "No-show at the trial session.",
    });
  }

  if (input.attended) {
    const ctx = await loadTrialContext(tx, input.bookingId);
    const recommended = input.recommendedCourseId
      ? await tx.course.findUnique({ where: { id: input.recommendedCourseId }, select: { name: true } })
      : null;
    const payload: TemplateVars = {
      ...ctx.payload,
      teacherFeedback: input.feedback ?? "-",
      recommendedCourse: recommended?.name ?? ctx.payload.courseName!,
    };
    await enqueueNotifications(
      tx,
      buildJobs(ctx, payload, [["TRIAL_FOLLOW_UP", new Date(now.getTime() + 2 * 3_600_000)]]),
    );
  }
}

// ═════════════════════════════════════════════════════════════════════════════
// Notifications
// ═════════════════════════════════════════════════════════════════════════════

async function loadTrialContext(tx: Db, bookingId: string) {
  const b = await tx.trialBooking.findUniqueOrThrow({
    where: { id: bookingId },
    select: {
      id: true,
      publicToken: true,
      lead: { select: { parentName: true, parentPhone: true, parentEmail: true, childName: true } },
      slot: {
        select: {
          startsAt: true,
          branchId: true,
          branch: { select: { name: true, address: true, timezone: true } },
          course: { select: { name: true } },
        },
      },
    },
  });

  const tz = b.slot.branch.timezone;
  const payload: TemplateVars = {
    parentName: b.lead.parentName,
    childName: b.lead.childName,
    courseName: b.slot.course?.name ?? "Robotik & Coding",
    branchName: b.slot.branch.name,
    branchAddress: b.slot.branch.address ?? "-",
    trialDate: formatDate(b.slot.startsAt, tz),
    trialTime: `${formatTime(b.slot.startsAt, tz)} ${timezoneLabel(tz)}`,
    manageUrl: `${env.APP_URL}/free-trial/confirmed/${b.publicToken}`,
  };

  return {
    bookingId: b.id,
    branchId: b.slot.branchId,
    startsAt: b.slot.startsAt,
    phone: b.lead.parentPhone,
    email: b.lead.parentEmail,
    payload,
  };
}

type TrialContext = Awaited<ReturnType<typeof loadTrialContext>>;

function buildJobs(ctx: TrialContext, payload: TemplateVars, plan: [NotificationEventValue, Date][]): EnqueueInput[] {
  const jobs: EnqueueInput[] = [];
  for (const [event, scheduledAt] of plan) {
    const base = { event, payload, scheduledAt, branchId: ctx.branchId, entityType: ENTITY, entityId: ctx.bookingId };
    jobs.push({ ...base, channel: "WHATSAPP", recipient: ctx.phone, dedupeKey: `trial:${ctx.bookingId}:${event}:wa` });
    if (ctx.email && event !== "TRIAL_REMINDER_2H") {
      jobs.push({ ...base, channel: "EMAIL", recipient: ctx.email, dedupeKey: `trial:${ctx.bookingId}:${event}:email` });
    }
  }
  return jobs;
}

/** Confirmation now, reminders at H-24h and H-2h (skipped if already in the past). */
async function scheduleTrialNotifications(tx: Db, bookingId: string) {
  const ctx = await loadTrialContext(tx, bookingId);
  const now = Date.now();
  const start = ctx.startsAt.getTime();

  const plan: [NotificationEventValue, Date][] = [["TRIAL_BOOKED", new Date(now)]];
  if (start - 24 * 3_600_000 > now + 10 * 60_000) plan.push(["TRIAL_REMINDER_24H", new Date(start - 24 * 3_600_000)]);
  if (start - 2 * 3_600_000 > now) plan.push(["TRIAL_REMINDER_2H", new Date(start - 2 * 3_600_000)]);

  await enqueueNotifications(tx, buildJobs(ctx, ctx.payload, plan));
}
