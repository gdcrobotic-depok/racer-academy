import "server-only";
import { prisma, type Db } from "@/lib/db/prisma";
import { DAY_LABELS, hhmmToMinutes } from "@/lib/constants/operations";
import { crossBranchOverlaps } from "@/lib/services/operations/teacher-schedule";
import { minutesToHHMM } from "@/lib/utils/dates";
import { Errors } from "@/lib/utils/errors";
import type { AvailabilityInput } from "@/lib/validations/settings";

/** Teachers who can be scheduled at the branch (TEACHER grant + active profile). */
export async function listBranchTeachers(db: Db, branchId: string) {
  return db.teacherProfile.findMany({
    where: { isActive: true, user: { roles: { some: { role: "TEACHER", branchId } } } },
    orderBy: { employeeCode: "asc" },
    // Explicit select only — PIN/pay columns are not granted to the API role.
    select: { id: true, employeeCode: true, user: { select: { fullName: true } } },
  });
}

export async function getAvailability(db: Db, teacherId: string, branchId: string) {
  return db.teacherAvailability.findMany({
    where: { teacherId, branchId },
    orderBy: [{ dayOfWeek: "asc" }, { startMinute: "asc" }],
    select: { id: true, dayOfWeek: true, startMinute: true, endMinute: true },
  });
}

/**
 * The teacher's windows at every *other* branch. Read on the service connection on
 * purpose: a branch manager cannot see other branches under RLS, but the overlap
 * rule must still consider them. Only times and branch codes are returned.
 */
export async function getOtherBranchAvailability(teacherId: string, branchId: string) {
  const rows = await prisma.teacherAvailability.findMany({
    where: { teacherId, branchId: { not: branchId } },
    orderBy: [{ dayOfWeek: "asc" }, { startMinute: "asc" }],
    select: { dayOfWeek: true, startMinute: true, endMinute: true, branch: { select: { code: true } } },
  });
  return rows.map((r) => ({
    dayOfWeek: r.dayOfWeek,
    startTime: minutesToHHMM(r.startMinute),
    endTime: minutesToHHMM(r.endMinute),
    branchCode: r.branch.code,
  }));
}

/** Replaces the teacher's weekly windows at one branch in a single transaction. */
export async function replaceAvailability(tx: Db, input: AvailabilityInput) {
  const teacher = await tx.teacherProfile.findFirst({
    where: { id: input.teacherId, isActive: true, user: { roles: { some: { role: "TEACHER", branchId: input.branchId } } } },
    select: { id: true },
  });
  if (!teacher) throw Errors.validation("This teacher is not assigned to the branch.");

  const clashes = crossBranchOverlaps(input.windows, await getOtherBranchAvailability(input.teacherId, input.branchId));
  if (clashes.length > 0) {
    const c = clashes[0]!;
    throw Errors.validation(
      `Overlaps availability at ${c.branchCode} on ${DAY_LABELS[c.other.dayOfWeek]} ${c.other.startTime}–${c.other.endTime}. A teacher can only be at one branch at a time.`,
    );
  }

  await tx.teacherAvailability.deleteMany({ where: { teacherId: input.teacherId, branchId: input.branchId } });
  if (input.windows.length > 0) {
    await tx.teacherAvailability.createMany({
      data: input.windows.map((w) => ({
        teacherId: input.teacherId,
        branchId: input.branchId,
        dayOfWeek: w.dayOfWeek,
        startMinute: hhmmToMinutes(w.startTime),
        endMinute: hhmmToMinutes(w.endTime),
      })),
    });
  }
  return { windows: input.windows.length };
}
