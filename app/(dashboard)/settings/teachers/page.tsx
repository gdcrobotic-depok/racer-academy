import { requirePagePermission } from "@/lib/auth/guards";
import { prisma } from "@/lib/db/prisma";
import { listTeacherCandidates, listTeachers, suggestEmployeeCode } from "@/lib/services/settings/teacher-admin.service";
import { TeacherManager } from "@/components/settings/teacher-manager";
import { PageHeader } from "@/components/layout/page-header";

export const metadata = { title: "Teachers" };

/**
 * Super-admin only. Reads through the service connection because pay rate and PIN
 * state are not exposed to the API role; the permission check above is the gate.
 */
export default async function TeachersPage() {
  await requirePagePermission("settings:manage");
  const [teachers, candidates, nextCode, branches] = await Promise.all([
    listTeachers(),
    listTeacherCandidates(),
    suggestEmployeeCode(),
    prisma.branch.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true, code: true } }),
  ]);

  return (
    <>
      <PageHeader
        title="Teachers"
        description="The employee code + PIN unlock the lab kiosk. Branches here are the TEACHER role grants used for scheduling."
      />
      <TeacherManager
        nextCode={nextCode}
        branches={branches}
        candidates={candidates.map((c) => ({ id: c.id, label: `${c.fullName}${c.email ? ` · ${c.email}` : ""}` }))}
        teachers={teachers.map((t) => ({
          id: t.id,
          userId: t.userId,
          name: t.user.fullName,
          email: t.user.email,
          userActive: t.user.isActive,
          employeeCode: t.employeeCode,
          maxStudentsPerSlot: t.maxStudentsPerSlot,
          specialties: t.specialties,
          hourlyRate: t.hourlyRate,
          isActive: t.isActive,
          hasPin: t.hasPin,
          pinLocked: t.pinLocked,
          availabilityCount: t._count.availability,
          branchIds: t.user.roles.flatMap((r) => (r.branchId ? [r.branchId] : [])),
          branchCodes: t.user.roles.flatMap((r) => (r.branch ? [r.branch.code] : [])),
        }))}
      />
    </>
  );
}
