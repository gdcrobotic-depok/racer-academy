"use server";

import { revalidatePath } from "next/cache";
import { assertPermission, requireUser } from "@/lib/auth/guards";
import { withRLS } from "@/lib/db/with-rls";
import {
  assignKitToEnrollment,
  createKit,
  createKitType,
  removeKit,
  returnKit,
  updateKit,
} from "@/lib/services/operations/kit.service";
import { runAction, type ActionResult } from "@/lib/utils/action-result";
import { Errors } from "@/lib/utils/errors";
import {
  assignKitSchema,
  createKitSchema,
  createKitTypeSchema,
  removeKitSchema,
  returnKitSchema,
  updateKitSchema,
} from "@/lib/validations/kit";

/** Kit types are catalogue data: RLS lets only SUPER_ADMIN (settings:manage) write them. */
export async function createKitTypeAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requireUser();
    assertPermission(user, "settings:manage");
    const data = createKitTypeSchema.parse(input);

    await withRLS(user, (tx) => createKitType(tx, data));
    revalidatePath("/inventory/kits");
    revalidatePath("/settings/courses");
  });
}

export async function createKitAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requireUser();
    const data = createKitSchema.parse(input);
    assertPermission(user, "classes:manage", data.branchId);

    await withRLS(user, (tx) => createKit(tx, data));
    revalidatePath("/inventory/kits");
  });
}

export async function updateKitAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requireUser();
    const data = updateKitSchema.parse(input);

    await withRLS(user, async (tx) => {
      const kit = await tx.kit.findUnique({ where: { id: data.kitId }, select: { branchId: true } });
      if (!kit) throw Errors.notFound("Kit");
      assertPermission(user, "classes:manage", kit.branchId);
      if (data.branchId !== kit.branchId) assertPermission(user, "classes:manage", data.branchId);
      await updateKit(tx, data);
    });
    revalidatePath("/inventory/kits");
  });
}

export async function removeKitAction(input: unknown): Promise<ActionResult<{ outcome: "deleted" | "retired" }>> {
  return runAction(async () => {
    const user = await requireUser();
    const { kitId } = removeKitSchema.parse(input);

    const outcome = await withRLS(user, async (tx) => {
      const kit = await tx.kit.findUnique({ where: { id: kitId }, select: { branchId: true } });
      if (!kit) throw Errors.notFound("Kit");
      assertPermission(user, "classes:manage", kit.branchId);
      return removeKit(tx, kitId);
    });
    revalidatePath("/inventory/kits");
    return { outcome };
  });
}

export async function assignKitAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requireUser();
    const data = assignKitSchema.parse(input);

    const batchId = await withRLS(user, async (tx) => {
      const e = await tx.enrollment.findUnique({
        where: { id: data.enrollmentId },
        select: { batchId: true, batch: { select: { branchId: true } } },
      });
      if (!e) throw Errors.notFound("Enrollment");
      assertPermission(user, "classes:manage", e.batch.branchId);
      await assignKitToEnrollment(tx, { ...data, actorId: user.id });
      return e.batchId;
    });

    revalidatePath(`/classes/${batchId}`);
    revalidatePath("/inventory/kits");
  });
}

export async function returnKitAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requireUser();
    const data = returnKitSchema.parse(input);

    const batchId = await withRLS(user, async (tx) => {
      const a = await tx.kitAssignment.findUnique({
        where: { id: data.assignmentId },
        select: { batchId: true, kit: { select: { branchId: true } } },
      });
      if (!a) throw Errors.notFound("Kit assignment");
      assertPermission(user, "classes:manage", a.kit.branchId);
      await returnKit(tx, { ...data, actorId: user.id });
      return a.batchId;
    });

    if (batchId) revalidatePath(`/classes/${batchId}`);
    revalidatePath("/inventory/kits");
  });
}
