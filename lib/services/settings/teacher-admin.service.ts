import "server-only";
import { prisma } from "@/lib/db/prisma";
import { toRupiah } from "@/lib/utils/money";
import { Errors } from "@/lib/utils/errors";
import type { TeacherInput } from "@/lib/validations/settings";

/**
 * Teacher profiles. The PIN hash and pay rate are not granted to the API role
 * (02_rls.sql), so this module runs on the service connection and callers must check
 * settings:manage first.
 */

export async function listTeachers() {
  const rows = await prisma.teacherProfile.findMany({
    orderBy: [{ isActive: "desc" }, { employeeCode: "asc" }],
    select: {
      id: true,
      userId: true,
      employeeCode: true,
      maxStudentsPerSlot: true,
      specialties: true,
      hourlyRate: true,
      isActive: true,
      pinHash: true,
      pinLockedUntil: true,
      user: {
        select: {
          fullName: true,
          email: true,
          isActive: true,
          roles: { where: { role: "TEACHER" }, select: { branchId: true, branch: { select: { code: true } } } },
        },
      },
      _count: { select: { availability: true } },
    },
  });
  // Never send the hash itself anywhere.
  return rows.map(({ pinHash, hourlyRate, ...t }) => ({
    ...t,
    hasPin: Boolean(pinHash),
    pinLocked: Boolean(t.pinLockedUntil && t.pinLockedUntil > new Date()),
    hourlyRate: hourlyRate === null ? null : toRupiah(hourlyRate),
  }));
}

/** Profiles that could become teachers: active staff/users without a teacher profile. */
export async function listTeacherCandidates() {
  return prisma.profile.findMany({
    where: { isActive: true, teacherProfile: null, roles: { none: { role: { in: ["PARENT", "STUDENT"] } } } },
    orderBy: { fullName: "asc" },
    take: 500,
    select: { id: true, fullName: true, email: true },
  });
}

export async function suggestEmployeeCode(): Promise<string> {
  const codes = await prisma.teacherProfile.findMany({ where: { employeeCode: { startsWith: "T-" } }, select: { employeeCode: true } });
  const max = codes.reduce((m, c) => Math.max(m, Number(c.employeeCode.slice(2)) || 0), 0);
  return `T-${String(max + 1).padStart(3, "0")}`;
}

/**
 * Creates/updates the profile and syncs TEACHER role grants to `branchIds`.
 * Removing a branch is refused while the teacher still has upcoming sessions there.
 */
export async function saveTeacher(input: TeacherInput) {
  return prisma.$transaction(async (tx) => {
    const user = await tx.profile.findUnique({ where: { id: input.userId }, select: { isActive: true } });
    if (!user?.isActive) throw Errors.validation("Pick an active user", { userId: ["Inactive or missing"] });

    const branches = await tx.branch.count({ where: { id: { in: input.branchIds }, isActive: true } });
    if (branches !== input.branchIds.length) throw Errors.validation("Every branch must be active", { branchIds: ["Unknown branch"] });

    const data = {
      employeeCode: input.employeeCode,
      maxStudentsPerSlot: input.maxStudentsPerSlot,
      specialties: input.specialties,
      hourlyRate: input.hourlyRate ?? null,
      isActive: input.isActive,
    };

    let teacherId = input.teacherId;
    if (teacherId) {
      const t = await tx.teacherProfile.findUnique({ where: { id: teacherId }, select: { userId: true } });
      if (!t) throw Errors.notFound("Teacher");
      if (t.userId !== input.userId) throw Errors.validation("A teacher profile cannot move to another user.");
      if (!input.isActive) {
        const upcoming = await tx.classSession.count({ where: { teacherId, status: "SCHEDULED", startsAt: { gte: new Date() } } });
        if (upcoming > 0) throw Errors.conflict(`Reassign ${upcoming} upcoming session(s) before deactivating this teacher.`);
      }
      await tx.teacherProfile.update({ where: { id: teacherId }, data });
    } else {
      teacherId = (await tx.teacherProfile.create({ data: { ...data, userId: input.userId }, select: { id: true } })).id;
    }

    // Sync TEACHER grants.
    const current = await tx.userRole.findMany({ where: { userId: input.userId, role: "TEACHER" }, select: { id: true, branchId: true } });
    const removed = current.filter((r) => r.branchId && !input.branchIds.includes(r.branchId));
    for (const r of removed) {
      const upcoming = await tx.classSession.count({
        where: { teacherId, branchId: r.branchId!, status: "SCHEDULED", startsAt: { gte: new Date() } },
      });
      if (upcoming > 0) throw Errors.conflict("The teacher still has upcoming sessions at a branch you removed. Reassign them first.");
    }
    if (removed.length) {
      await tx.userRole.deleteMany({ where: { id: { in: removed.map((r) => r.id) } } });
      await tx.teacherAvailability.deleteMany({ where: { teacherId, branchId: { in: removed.map((r) => r.branchId!) } } });
    }
    await tx.userRole.createMany({
      data: input.branchIds.map((branchId) => ({ userId: input.userId, role: "TEACHER" as const, branchId })),
      skipDuplicates: true,
    });
    return { teacherId };
  });
}

export async function resetTeacherPin(teacherId: string) {
  await prisma.teacherProfile.update({
    where: { id: teacherId },
    data: { pinHash: null, pinFailedAttempts: 0, pinLockedUntil: null },
  });
}
