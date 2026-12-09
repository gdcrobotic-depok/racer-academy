import { branchWhere, requirePagePermission } from "@/lib/auth/guards";
import { withRLS } from "@/lib/db/with-rls";
import { BatchForm, type BatchFormOptions } from "@/components/classes/batch-form";
import { PageHeader } from "@/components/layout/page-header";

export const metadata = { title: "New batch" };

export default async function NewBatchPage() {
  const user = await requirePagePermission("classes:manage");
  const scope = branchWhere(user, "classes:manage");

  const options = await withRLS(user, async (tx): Promise<BatchFormOptions> => {
    const [branches, rooms, teachers, courses] = await Promise.all([
      tx.branch.findMany({
        where: { isActive: true, ...(scope.branchId ? { id: scope.branchId } : {}) },
        orderBy: { name: "asc" },
        select: { id: true, name: true },
      }),
      tx.room.findMany({ where: { isActive: true, ...scope }, orderBy: { name: "asc" }, select: { id: true, name: true, branchId: true, capacity: true } }),
      // Explicit select only: PIN / pay columns are not granted to the API role.
      tx.teacherProfile.findMany({
        where: { isActive: true },
        select: {
          id: true,
          user: { select: { fullName: true, roles: { where: { role: "TEACHER" }, select: { branchId: true } } } },
        },
      }),
      tx.course.findMany({
        where: { isActive: true },
        orderBy: [{ track: "asc" }, { level: "asc" }],
        select: { id: true, name: true, sessionDurationMinutes: true, totalSessions: true },
      }),
    ]);
    return {
      branches,
      rooms,
      teachers: teachers.map((t) => ({
        id: t.id,
        name: t.user.fullName,
        branchIds: t.user.roles.flatMap((r) => (r.branchId ? [r.branchId] : [])),
      })),
      courses,
    };
  });

  return (
    <>
      <PageHeader title="New batch" description="Set the weekly times once — sessions are generated automatically." />
      <BatchForm options={options} />
    </>
  );
}
