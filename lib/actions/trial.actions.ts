"use server";

import { revalidatePath } from "next/cache";
import { assertPermission, requireUser } from "@/lib/auth/guards";
import { hasPermission } from "@/lib/auth/permissions";
import { prisma } from "@/lib/db/prisma";
import { withRLS } from "@/lib/db/with-rls";
import { getLeadBranchId } from "@/lib/services/crm/lead.service";
import {
  bookTrial,
  cancelTrialBooking,
  cancelTrialSlot,
  generateTrialSlots,
  getBookingAccessInfo,
  recordTrialOutcome,
  rescheduleTrialBooking,
  updateTrialSlot,
} from "@/lib/services/crm/trial-scheduling.service";
import { runAction, type ActionResult } from "@/lib/utils/action-result";
import { Errors } from "@/lib/utils/errors";
import {
  cancelSlotSchema,
  cancelTrialSchema,
  generateSlotsSchema,
  rescheduleTrialSchema,
  staffBookTrialSchema,
  trialOutcomeSchema,
  updateSlotSchema,
} from "@/lib/validations/trial";

async function leadIdForBooking(db: Parameters<typeof getBookingAccessInfo>[0], bookingId: string) {
  const b = await db.trialBooking.findUnique({ where: { id: bookingId }, select: { leadId: true } });
  if (!b) throw Errors.notFound("Trial booking");
  return b.leadId;
}

function revalidateCrm(leadId?: string) {
  revalidatePath("/crm/pipeline");
  revalidatePath("/crm/trial-slots");
  revalidatePath("/crm/leads");
  revalidatePath("/teach");
  if (leadId) revalidatePath(`/crm/leads/${leadId}`);
}

export async function staffBookTrialAction(input: unknown): Promise<ActionResult<{ bookingId: string }>> {
  return runAction(async () => {
    const user = await requireUser();
    const data = staffBookTrialSchema.parse(input);

    const result = await withRLS(user, async (tx) => {
      assertPermission(user, "crm:write", await getLeadBranchId(tx, data.leadId));
      return bookTrial(tx, { leadId: data.leadId, slotId: data.slotId, actorId: user.id, minLeadMinutes: 0 });
    });

    revalidateCrm(data.leadId);
    return { bookingId: result.bookingId };
  });
}

export async function cancelTrialAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requireUser();
    const data = cancelTrialSchema.parse(input);

    const leadId = await withRLS(user, async (tx) => {
      const { branchId } = await getBookingAccessInfo(tx, data.bookingId);
      assertPermission(user, "crm:write", branchId);
      await cancelTrialBooking(tx, { bookingId: data.bookingId, reason: data.reason, actorId: user.id });
      return leadIdForBooking(tx, data.bookingId);
    });

    revalidateCrm(leadId);
  });
}

export async function rescheduleTrialAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requireUser();
    const data = rescheduleTrialSchema.parse(input);

    const leadId = await withRLS(user, async (tx) => {
      const { branchId } = await getBookingAccessInfo(tx, data.bookingId);
      assertPermission(user, "crm:write", branchId);
      await rescheduleTrialBooking(tx, { bookingId: data.bookingId, newSlotId: data.newSlotId, actorId: user.id });
      return leadIdForBooking(tx, data.bookingId);
    });

    revalidateCrm(leadId);
  });
}

/**
 * Managers (trial:outcome) or the teacher who runs the slot. Teachers have no write
 * policy on leads, so after the explicit ownership check this runs on the service
 * connection as a system flow.
 */
export async function recordTrialOutcomeAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requireUser();
    const data = trialOutcomeSchema.parse(input);

    const access = await getBookingAccessInfo(prisma, data.bookingId);
    const isOwnTrial = user.teacherId !== null && user.teacherId === access.teacherId;
    if (!isOwnTrial && !hasPermission(user.roles, "trial:outcome", access.branchId)) throw Errors.forbidden();

    await prisma.$transaction((tx) => recordTrialOutcome(tx, { ...data, actorId: user.id }));

    revalidateCrm(await leadIdForBooking(prisma, data.bookingId));
  });
}

export async function generateTrialSlotsAction(
  input: unknown,
): Promise<ActionResult<{ created: number; skipped: number }>> {
  return runAction(async () => {
    const user = await requireUser();
    const data = generateSlotsSchema.parse(input);
    assertPermission(user, "trial:schedule", data.branchId);

    const result = await withRLS(user, (tx) => generateTrialSlots(tx, data));
    revalidateCrm();
    return result;
  });
}

export async function cancelTrialSlotAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requireUser();
    const { slotId } = cancelSlotSchema.parse(input);

    await withRLS(user, async (tx) => {
      const slot = await tx.trialSlot.findUnique({ where: { id: slotId }, select: { branchId: true } });
      if (!slot) throw Errors.notFound("Slot");
      assertPermission(user, "trial:schedule", slot.branchId);
      await cancelTrialSlot(tx, slotId);
    });

    revalidateCrm();
  });
}

export async function updateTrialSlotAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requireUser();
    const data = updateSlotSchema.parse(input);

    await withRLS(user, async (tx) => {
      const slot = await tx.trialSlot.findUnique({ where: { id: data.slotId }, select: { branchId: true } });
      if (!slot) throw Errors.notFound("Slot");
      assertPermission(user, "trial:schedule", slot.branchId);
      await updateTrialSlot(tx, data);
    });

    revalidateCrm();
  });
}
