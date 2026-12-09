import { z } from "zod";
import { branchWhere, requirePagePermission } from "@/lib/auth/guards";
import { hasPermission } from "@/lib/auth/permissions";
import { withRLS } from "@/lib/db/with-rls";
import { getAvailability, getOtherBranchAvailability, listBranchTeachers } from "@/lib/services/settings/availability.service";
import { minutesToHHMM } from "@/lib/utils/dates";
import { AvailabilityEditor } from "@/components/settings/availability-editor";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";

export const metadata = { title: "Teacher availability" };

export default async function AvailabilityPage({ searchParams }: { searchParams: Promise<{ branch?: string; teacher?: string }> }) {
  const user = await requirePagePermission("classes:manage");
  const params = await searchParams;
  const scope = branchWhere(user, "classes:manage");

  const data = await withRLS(user, async (tx) => {
    const branches = await tx.branch.findMany({
      where: { isActive: true, ...(scope.branchId ? { id: scope.branchId } : {}) },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    });
    const requested = z.uuid().safeParse(params.branch).data;
    const branchId = branches.find((b) => b.id === requested)?.id ?? branches[0]?.id;
    if (!branchId) return { branches, branchId: undefined, teachers: [], teacherId: undefined, windows: [] };

    const teachers = await listBranchTeachers(tx, branchId);
    const teacherId = teachers.find((t) => t.id === params.teacher)?.id ?? teachers[0]?.id;
    const windows = teacherId ? await getAvailability(tx, teacherId, branchId) : [];
    return { branches, branchId, teachers, teacherId, windows };
  });
  const others = data.teacherId && data.branchId ? await getOtherBranchAvailability(data.teacherId, data.branchId) : [];

  return (
    <>
      <PageHeader
        title="Teacher availability"
        description="Weekly times a teacher can run free trials at a branch. The trial-slot generator cuts these into bookable slots."
      />
      <form className="mb-6 flex flex-wrap items-end gap-3 rounded-lg border bg-card p-3">
        <div className="grid gap-1.5">
          <Label htmlFor="branch">Branch</Label>
          <div className="w-52">
            <NativeSelect id="branch" name="branch" defaultValue={data.branchId}>
              {data.branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </NativeSelect>
          </div>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="teacher">Teacher</Label>
          <div className="w-64">
            <NativeSelect id="teacher" name="teacher" defaultValue={data.teacherId}>
              {data.teachers.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.employeeCode} · {t.user.fullName}
                </option>
              ))}
            </NativeSelect>
          </div>
        </div>
        <Button type="submit" variant="secondary">
          Show
        </Button>
      </form>

      {!data.branchId ? (
        <p className="text-sm text-muted-foreground">No active branch.</p>
      ) : !data.teacherId ? (
        <Card className="max-w-xl">
          <CardContent className="text-sm text-muted-foreground">
            No teachers are assigned to this branch.
            {hasPermission(user.roles, "settings:manage") ? " Add the branch to a teacher under Settings → Teachers." : " Ask a super admin to assign teachers."}
          </CardContent>
        </Card>
      ) : (
        <AvailabilityEditor
          key={`${data.teacherId}:${data.branchId}`}
          teacherId={data.teacherId}
          branchId={data.branchId}
          others={others}
          initial={data.windows.map((w) => ({ dayOfWeek: w.dayOfWeek, startTime: minutesToHHMM(w.startMinute), endTime: minutesToHHMM(w.endMinute) }))}
        />
      )}
    </>
  );
}
