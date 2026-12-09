"use server";

import { revalidatePath } from "next/cache";
import { assertPermission, requireUser } from "@/lib/auth/guards";
import { prisma } from "@/lib/db/prisma";
import { inviteGuardianToPortal } from "@/lib/services/people/guardian.service";
import { runAction, type ActionResult } from "@/lib/utils/action-result";
import { Errors } from "@/lib/utils/errors";
import { enforceRateLimit } from "@/lib/utils/rate-limit";
import { inviteGuardianSchema } from "@/lib/validations/student";

export async function inviteGuardianAction(
  input: unknown,
): Promise<ActionResult<{ email: string; linkedExisting: boolean }>> {
  return runAction(async () => {
    const user = await requireUser();
    const { guardianId } = inviteGuardianSchema.parse(input);
    await enforceRateLimit(`invite:user:${user.id}`, 20, 3600);

    const guardian = await prisma.guardian.findUnique({
      where: { id: guardianId },
      select: { branchId: true, students: { select: { studentId: true } } },
    });
    if (!guardian) throw Errors.notFound("Guardian");
    assertPermission(user, "students:write", guardian.branchId);

    const result = await inviteGuardianToPortal(guardianId);
    for (const s of guardian.students) revalidatePath(`/students/${s.studentId}`);
    return result;
  });
}
