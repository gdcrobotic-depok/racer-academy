"use server";

import { revalidatePath } from "next/cache";
import { assertPermission, requireUser } from "@/lib/auth/guards";
import { withRLS } from "@/lib/db/with-rls";
import {
  addLeadActivity,
  assignLead,
  getLeadBranchId,
  transitionLead,
} from "@/lib/services/crm/lead.service";
import { isManualTransition, manualTransitionHint } from "@/lib/services/crm/lead-state";
import { runAction, type ActionResult } from "@/lib/utils/action-result";
import { AppError } from "@/lib/utils/errors";
import { leadAssignSchema, leadNoteSchema, leadStatusChangeSchema } from "@/lib/validations/lead";

/**
 * Staff CRM actions. Pattern: authenticate → validate → authorise on the lead's branch →
 * run inside withRLS (Postgres policies re-check the same rule) → revalidate.
 */

function revalidateLead(leadId: string) {
  revalidatePath("/crm/pipeline");
  revalidatePath("/crm/leads");
  revalidatePath(`/crm/leads/${leadId}`);
}

export async function changeLeadStatusAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requireUser();
    const data = leadStatusChangeSchema.parse(input);

    await withRLS(user, async (tx) => {
      const branchId = await getLeadBranchId(tx, data.leadId);
      assertPermission(user, "crm:write", branchId);

      const lead = await tx.lead.findUniqueOrThrow({ where: { id: data.leadId }, select: { status: true } });
      if (!isManualTransition(lead.status, data.toStatus)) {
        throw new AppError(
          "CONFLICT",
          manualTransitionHint(data.toStatus) ?? `A lead cannot move from ${lead.status} to ${data.toStatus}.`,
        );
      }

      await transitionLead(tx, { leadId: data.leadId, to: data.toStatus, actorId: user.id, reason: data.reason });
    });

    revalidateLead(data.leadId);
  });
}

export async function addLeadNoteAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requireUser();
    const data = leadNoteSchema.parse(input);

    await withRLS(user, async (tx) => {
      assertPermission(user, "crm:write", await getLeadBranchId(tx, data.leadId));
      await addLeadActivity(tx, { ...data, actorId: user.id });
    });

    revalidateLead(data.leadId);
  });
}

export async function assignLeadAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requireUser();
    const data = leadAssignSchema.parse(input);

    await withRLS(user, async (tx) => {
      const branchId = await getLeadBranchId(tx, data.leadId);
      assertPermission(user, "crm:write", branchId);

      if (data.assignedToId) {
        const staff = await tx.userRole.findFirst({
          where: {
            userId: data.assignedToId,
            role: { in: ["BRANCH_MANAGER", "SUPER_ADMIN"] },
            OR: [{ branchId }, { branchId: null }],
          },
          select: { id: true },
        });
        if (!staff) throw new AppError("VALIDATION", "That person cannot own leads in this branch.");
      }
      await assignLead(tx, data.leadId, data.assignedToId);
    });

    revalidateLead(data.leadId);
  });
}
