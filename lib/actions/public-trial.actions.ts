"use server";

import { prisma } from "@/lib/db/prisma";
import { PUBLIC_MIN_BOOKING_LEAD_MINUTES } from "@/lib/constants/crm";
import { assertHuman } from "@/lib/security/turnstile";
import { createPublicLead } from "@/lib/services/crm/lead.service";
import { bookTrial, listAvailableSlots, type AvailableSlotDto } from "@/lib/services/crm/trial-scheduling.service";
import { runAction, type ActionResult } from "@/lib/utils/action-result";
import { signToken, verifyToken } from "@/lib/utils/crypto";
import { AppError } from "@/lib/utils/errors";
import { toE164 } from "@/lib/utils/phone";
import { enforceRateLimit } from "@/lib/utils/rate-limit";
import { getClientIp } from "@/lib/utils/request";
import { publicLeadSchema } from "@/lib/validations/lead";
import { publicBookTrialSchema } from "@/lib/validations/trial";

/**
 * Public (unauthenticated) flow. These actions use the service connection, so every
 * input is validated, rate-limited and bot-checked here, and access to a lead is only
 * possible with the short-lived signed token returned by submitLeadAction.
 */

const BOOKING_TOKEN_PURPOSE = "trial-booking";
const BOOKING_TOKEN_TTL_SECONDS = 2 * 60 * 60;

interface BookingTokenPayload {
  leadId: string;
}

function readBookingToken(token: string): BookingTokenPayload {
  const data = verifyToken<BookingTokenPayload>(BOOKING_TOKEN_PURPOSE, token);
  if (!data) throw new AppError("UNAUTHORIZED", "Sesi pendaftaran sudah berakhir. Silakan isi formulir lagi.");
  return data;
}

export async function submitLeadAction(
  input: unknown,
): Promise<ActionResult<{ bookingToken: string; alreadyBooked: boolean }>> {
  return runAction(async () => {
    const ip = await getClientIp();
    await enforceRateLimit(`lead:ip:${ip}`, 5, 600);

    const data = publicLeadSchema.parse(input);

    // Honeypot filled → pretend success, store nothing.
    if (data.website) {
      return { bookingToken: signToken(BOOKING_TOKEN_PURPOSE, { leadId: crypto.randomUUID() }, 60), alreadyBooked: false };
    }

    await assertHuman(data.turnstileToken, ip);

    const parentPhone = toE164(data.parentPhone);
    await enforceRateLimit(`lead:phone:${parentPhone}`, 3, 3600);

    const lead = await prisma.$transaction((tx) =>
      createPublicLead(tx, {
        branchId: data.branchId,
        parentName: data.parentName,
        parentPhone,
        parentEmail: data.parentEmail,
        childName: data.childName,
        childAge: data.childAge,
        preferredCourseId: data.preferredCourseId,
        utmSource: data.utmSource,
        utmMedium: data.utmMedium,
        utmCampaign: data.utmCampaign,
      }),
    );

    return {
      bookingToken: signToken(BOOKING_TOKEN_PURPOSE, { leadId: lead.leadId }, BOOKING_TOKEN_TTL_SECONDS),
      alreadyBooked: lead.status === "TRIAL_BOOKED",
    };
  });
}

export interface PublicSlotsResult {
  timeZone: string;
  branchName: string;
  slots: AvailableSlotDto[];
}

export async function getPublicTrialSlotsAction(bookingToken: string): Promise<ActionResult<PublicSlotsResult>> {
  return runAction(async () => {
    const { leadId } = readBookingToken(String(bookingToken));

    const lead = await prisma.lead.findUnique({
      where: { id: leadId },
      select: { branchId: true, preferredCourseId: true, branch: { select: { name: true, timezone: true } } },
    });
    if (!lead) throw new AppError("NOT_FOUND", "Data pendaftaran tidak ditemukan. Silakan isi formulir lagi.");

    const slots = await listAvailableSlots(prisma, {
      branchId: lead.branchId,
      courseId: lead.preferredCourseId,
      minLeadMinutes: PUBLIC_MIN_BOOKING_LEAD_MINUTES,
    });

    return { timeZone: lead.branch.timezone, branchName: lead.branch.name, slots };
  });
}

export async function bookPublicTrialAction(input: unknown): Promise<ActionResult<{ publicToken: string }>> {
  return runAction(async () => {
    const ip = await getClientIp();
    await enforceRateLimit(`trial-book:ip:${ip}`, 10, 600);

    const data = publicBookTrialSchema.parse(input);
    const { leadId } = readBookingToken(data.bookingToken);

    const booking = await prisma.$transaction(
      (tx) =>
        bookTrial(tx, {
          leadId,
          slotId: data.slotId,
          actorId: null,
          minLeadMinutes: PUBLIC_MIN_BOOKING_LEAD_MINUTES,
        }),
      { timeout: 15_000 },
    );

    return { publicToken: booking.publicToken };
  });
}
