import "server-only";
import type { Db } from "@/lib/db/prisma";
import { AppError, Errors } from "@/lib/utils/errors";
import type { CreateKitInput, CreateKitTypeInput, UpdateKitInput } from "@/lib/validations/kit";

type BranchFilter = { branchId?: { in: string[] } };

export async function listKits(
  db: Db,
  opts: { branchFilter: BranchFilter; status?: string; kitTypeId?: string },
) {
  return db.kit.findMany({
    where: {
      ...opts.branchFilter,
      ...(opts.status ? { status: opts.status as "AVAILABLE" } : {}),
      ...(opts.kitTypeId ? { kitTypeId: opts.kitTypeId } : {}),
    },
    orderBy: [{ kitType: { name: "asc" } }, { serialNumber: "asc" }],
    take: 500,
    select: {
      id: true,
      serialNumber: true,
      assetTag: true,
      status: true,
      condition: true,
      purchaseDate: true,
      lastMaintenanceAt: true,
      purchaseCost: true,
      notes: true,
      branchId: true,
      kitTypeId: true,
      branch: { select: { code: true } },
      kitType: { select: { name: true } },
      assignments: {
        where: { returnedAt: null },
        take: 1,
        select: { assignedAt: true, student: { select: { fullName: true } }, batch: { select: { code: true } } },
      },
    },
  });
}

export async function createKit(db: Db, input: CreateKitInput) {
  const type = await db.kitType.findFirst({ where: { id: input.kitTypeId, isActive: true }, select: { id: true } });
  if (!type) throw Errors.validation("Kit type not found", { kitTypeId: ["Pick a kit type"] });

  return db.kit.create({
    data: {
      branchId: input.branchId,
      kitTypeId: input.kitTypeId,
      serialNumber: input.serialNumber.toUpperCase(),
      assetTag: input.assetTag || null,
      purchaseDate: input.purchaseDate ? new Date(`${input.purchaseDate}T00:00:00Z`) : null,
      purchaseCost: input.purchaseCost,
    },
    select: { id: true },
  });
}

async function lockKit(tx: Db, kitId: string) {
  const rows = await tx.$queryRaw<{ id: string; status: string; branchId: string; kitTypeId: string }[]>`
    select id, status::text as status, branch_id as "branchId", kit_type_id as "kitTypeId"
      from kits where id = ${kitId}::uuid for update`;
  const kit = rows[0];
  if (!kit) throw Errors.notFound("Kit");
  return kit;
}

async function hasUpcomingTrialReservation(tx: Db, kitId: string) {
  const reserved = await tx.trialBooking.findFirst({
    where: { kitId, status: { in: ["BOOKED", "CONFIRMED"] }, slot: { endsAt: { gt: new Date() } } },
    select: { id: true },
  });
  return reserved !== null;
}

/**
 * Edits a kit's details. While a kit is handed out (ASSIGNED) or reserved for an
 * upcoming trial, its branch, type and status stay as they are.
 * Must run inside a transaction (the kit row is locked).
 */
export async function updateKit(tx: Db, input: UpdateKitInput) {
  const kit = await lockKit(tx, input.kitId);
  const isAssigned = kit.status === "ASSIGNED";
  const nextStatus = isAssigned ? "ASSIGNED" : (input.status ?? kit.status);

  const moves = input.branchId !== kit.branchId || input.kitTypeId !== kit.kitTypeId;
  if (isAssigned && (moves || input.status !== undefined)) {
    throw Errors.conflict("This kit is with a student. Return it first to change its branch, type or status.");
  }
  if ((moves || nextStatus !== "AVAILABLE") && (await hasUpcomingTrialReservation(tx, kit.id))) {
    throw Errors.conflict("This kit is reserved for an upcoming free trial, so its branch, type and status can't change yet.");
  }

  if (input.kitTypeId !== kit.kitTypeId) {
    const type = await tx.kitType.findFirst({ where: { id: input.kitTypeId, isActive: true }, select: { id: true } });
    if (!type) throw Errors.validation("Kit type not found", { kitTypeId: ["Pick a kit type"] });
  }

  await tx.kit.update({
    where: { id: kit.id },
    data: {
      branchId: input.branchId,
      kitTypeId: input.kitTypeId,
      serialNumber: input.serialNumber.toUpperCase(),
      assetTag: input.assetTag || null,
      purchaseDate: input.purchaseDate ? new Date(`${input.purchaseDate}T00:00:00Z`) : null,
      purchaseCost: input.purchaseCost ?? null,
      status: nextStatus as "AVAILABLE",
      condition: input.condition,
      notes: input.notes || null,
    },
  });
}

/**
 * Removes a kit. A kit with no history (never assigned, booked, serviced or sold) is
 * deleted; one with history is kept for the records and marked RETIRED instead.
 * Must run inside a transaction (the kit row is locked).
 */
export async function removeKit(tx: Db, kitId: string): Promise<"deleted" | "retired"> {
  const kit = await lockKit(tx, kitId);
  if (kit.status === "ASSIGNED") throw Errors.conflict("This kit is with a student. Return it before removing it.");
  if (await hasUpcomingTrialReservation(tx, kit.id)) {
    throw Errors.conflict("This kit is reserved for an upcoming free trial. Move or cancel that trial first.");
  }

  const [assignments, logs, bookings, invoiceItems] = await Promise.all([
    tx.kitAssignment.count({ where: { kitId } }),
    tx.kitMaintenanceLog.count({ where: { kitId } }),
    tx.trialBooking.count({ where: { kitId } }),
    tx.invoiceItem.count({ where: { kitId } }),
  ]);

  if (assignments + logs + bookings + invoiceItems === 0) {
    await tx.kit.delete({ where: { id: kitId } });
    return "deleted";
  }
  await tx.kit.update({ where: { id: kitId }, data: { status: "RETIRED" } });
  return "retired";
}

export async function createKitType(db: Db, input: CreateKitTypeInput) {
  return db.kitType.create({
    data: {
      code: input.code.toUpperCase(),
      name: input.name,
      manufacturer: input.manufacturer || null,
      unitCost: input.unitCost ?? 0,
      salePrice: input.salePrice ?? null,
    },
    select: { id: true, name: true },
  });
}

/** Kits of the right type that can be handed out for a whole term right now. */
export async function listAssignableKits(db: Db, branchId: string, kitTypeId: string | null) {
  return db.kit.findMany({
    where: {
      branchId,
      status: "AVAILABLE",
      ...(kitTypeId ? { kitTypeId } : {}),
      assignments: { none: { returnedAt: null } },
      trialBookings: { none: { status: { in: ["BOOKED", "CONFIRMED"] }, slot: { endsAt: { gt: new Date() } } } },
    },
    orderBy: { serialNumber: "asc" },
    take: 200,
    select: { id: true, serialNumber: true },
  });
}

/**
 * Term-long allocation of a kit to an enrolled student. The kit row is locked so two
 * staff cannot hand out the same kit; future trial reservations of the kit block it.
 */
export async function assignKitToEnrollment(tx: Db, input: { kitId: string; enrollmentId: string; actorId: string }) {
  const enrollment = await tx.enrollment.findUnique({
    where: { id: input.enrollmentId },
    select: {
      status: true,
      studentId: true,
      batchId: true,
      batch: { select: { branchId: true, course: { select: { requiredKitTypeId: true } } } },
    },
  });
  if (!enrollment) throw Errors.notFound("Enrollment");
  if (enrollment.status !== "ACTIVE") throw Errors.conflict("Kits can only be assigned to active enrolments.");

  const kits = await tx.$queryRaw<{ id: string; status: string; branchId: string; kitTypeId: string }[]>`
    select id, status::text as status, branch_id as "branchId", kit_type_id as "kitTypeId"
      from kits where id = ${input.kitId}::uuid for update`;
  const kit = kits[0];
  if (!kit) throw Errors.notFound("Kit");
  if (kit.branchId !== enrollment.batch.branchId) throw Errors.validation("The kit belongs to another branch.");
  if (kit.status !== "AVAILABLE") throw Errors.conflict(`This kit is ${kit.status.toLowerCase()}.`);

  const required = enrollment.batch.course.requiredKitTypeId;
  if (required && kit.kitTypeId !== required) throw Errors.validation("This course needs a different kit type.");

  const reserved = await tx.trialBooking.findFirst({
    where: { kitId: kit.id, status: { in: ["BOOKED", "CONFIRMED"] }, slot: { endsAt: { gt: new Date() } } },
    select: { id: true },
  });
  if (reserved) throw Errors.conflict("This kit is reserved for an upcoming free trial.");

  const existing = await tx.kitAssignment.findFirst({
    where: { studentId: enrollment.studentId, batchId: enrollment.batchId, returnedAt: null },
    select: { id: true },
  });
  if (existing) throw Errors.conflict("The student already has a kit for this batch. Return it first.");

  await tx.kitAssignment.create({
    data: { kitId: kit.id, studentId: enrollment.studentId, batchId: enrollment.batchId, assignedById: input.actorId },
  });
  await tx.kit.update({ where: { id: kit.id }, data: { status: "ASSIGNED" } });
}

/** Returning a damaged kit sends it to maintenance and opens a maintenance log. */
export async function returnKit(
  tx: Db,
  input: { assignmentId: string; condition: "GOOD" | "FAIR" | "DAMAGED"; missingParts?: string; actorId: string },
) {
  const assignment = await tx.kitAssignment.findUnique({
    where: { id: input.assignmentId },
    select: { kitId: true, returnedAt: true },
  });
  if (!assignment) throw Errors.notFound("Kit assignment");
  if (assignment.returnedAt) throw new AppError("CONFLICT", "This kit was already returned.");

  const needsRepair = input.condition === "DAMAGED" || Boolean(input.missingParts);
  await tx.kitAssignment.update({
    where: { id: input.assignmentId },
    data: { returnedAt: new Date(), returnCondition: input.condition, missingParts: input.missingParts || null },
  });
  await tx.kit.update({
    where: { id: assignment.kitId },
    data: { status: needsRepair ? "MAINTENANCE" : "AVAILABLE", condition: input.condition },
  });
  if (needsRepair) {
    await tx.kitMaintenanceLog.create({
      data: {
        kitId: assignment.kitId,
        reportedById: input.actorId,
        issue: [input.condition === "DAMAGED" ? "Returned damaged" : null, input.missingParts && `Missing: ${input.missingParts}`]
          .filter(Boolean)
          .join(". "),
      },
    });
  }
}
