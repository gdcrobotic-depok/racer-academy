"use server";

import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/auth/guards";
import { withRLS } from "@/lib/db/with-rls";
import { replaceAvailability } from "@/lib/services/settings/availability.service";
import { runAction, type ActionResult } from "@/lib/utils/action-result";
import { Errors } from "@/lib/utils/errors";
import { availabilitySchema } from "@/lib/validations/settings";

/**
 * Teacher self-service. A teacher may only change their own windows, at branches
 * where they hold the TEACHER role — enforced here and again by the
 * teacher_availability_write RLS policy.
 */
export async function saveOwnAvailabilityAction(input: unknown): Promise<ActionResult<{ windows: number }>> {
  return runAction(async () => {
    const user = await requirePermission("teach:access");
    if (!user.teacherId) throw Errors.forbidden("Only teachers have availability.");
    const data = availabilitySchema.parse(input);
    if (data.teacherId !== user.teacherId) throw Errors.forbidden();

    const result = await withRLS(user, (tx) => replaceAvailability(tx, data));
    revalidatePath("/teach/availability");
    revalidatePath("/teach/schedule");
    revalidatePath("/settings/availability");
    return result;
  });
}
