"use server";

import { revalidatePath } from "next/cache";
import { assertPermission, requireUser } from "@/lib/auth/guards";
import { withRLS } from "@/lib/db/with-rls";
import {
  cancelClassSession,
  createBatch,
  enrollStudent,
  getBatchBranchId,
  withdrawEnrollment,
} from "@/lib/services/operations/batch.service";
import { generateSessionsForBatch, type GenerationConflict } from "@/lib/services/operations/session-generator";
import { runAction, type ActionResult } from "@/lib/utils/action-result";
import { Errors } from "@/lib/utils/errors";
import {
  cancelSessionSchema,
  createBatchSchema,
  enrollStudentSchema,
  generateSessionsSchema,
  withdrawEnrollmentSchema,
} from "@/lib/validations/batch";

function revalidateBatch(batchId: string) {
  revalidatePath("/classes");
  revalidatePath(`/classes/${batchId}`);
  revalidatePath("/teach");
}

export async function createBatchAction(
  input: unknown,
): Promise<ActionResult<{ batchId: string; code: string; created: number; conflicts: GenerationConflict[] }>> {
  return runAction(async () => {
    const user = await requireUser();
    const data = createBatchSchema.parse(input);
    assertPermission(user, "classes:manage", data.branchId);

    const result = await withRLS(user, (tx) => createBatch(tx, data));
    revalidateBatch(result.batchId);
    return result;
  });
}

export async function generateSessionsAction(
  input: unknown,
): Promise<ActionResult<{ created: number; conflicts: GenerationConflict[] }>> {
  return runAction(async () => {
    const user = await requireUser();
    const data = generateSessionsSchema.parse(input);

    const result = await withRLS(user, async (tx) => {
      assertPermission(user, "classes:manage", await getBatchBranchId(tx, data.batchId));
      return generateSessionsForBatch(tx, data.batchId, data.weeks);
    });
    revalidateBatch(data.batchId);
    return result;
  });
}

export async function enrollStudentAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requireUser();
    const data = enrollStudentSchema.parse(input);

    await withRLS(user, async (tx) => {
      assertPermission(user, "classes:manage", await getBatchBranchId(tx, data.batchId));
      await enrollStudent(tx, data);
    });
    revalidateBatch(data.batchId);
    revalidatePath(`/students/${data.studentId}`);
  });
}

export async function withdrawEnrollmentAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requireUser();
    const data = withdrawEnrollmentSchema.parse(input);

    const ids = await withRLS(user, async (tx) => {
      const e = await tx.enrollment.findUnique({
        where: { id: data.enrollmentId },
        select: { batchId: true, studentId: true, batch: { select: { branchId: true } } },
      });
      if (!e) throw Errors.notFound("Enrollment");
      assertPermission(user, "classes:manage", e.batch.branchId);
      await withdrawEnrollment(tx, data);
      return e;
    });
    revalidateBatch(ids.batchId);
    revalidatePath(`/students/${ids.studentId}`);
  });
}

export async function cancelSessionAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requireUser();
    const data = cancelSessionSchema.parse(input);

    const batchId = await withRLS(user, async (tx) => {
      const s = await tx.classSession.findUnique({
        where: { id: data.sessionId },
        select: { batchId: true, branchId: true },
      });
      if (!s) throw Errors.notFound("Session");
      assertPermission(user, "classes:manage", s.branchId);
      await cancelClassSession(tx, data.sessionId, data.reason);
      return s.batchId;
    });
    revalidateBatch(batchId);
  });
}
