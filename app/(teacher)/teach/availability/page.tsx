import Link from "next/link";
import { requirePagePermission } from "@/lib/auth/guards";
import { withRLS } from "@/lib/db/with-rls";
import { getAvailability, getOtherBranchAvailability } from "@/lib/services/settings/availability.service";
import { minutesToHHMM } from "@/lib/utils/dates";
import { cn } from "@/lib/utils/cn";
import { AvailabilityEditor } from "@/components/settings/availability-editor";

export const metadata = { title: "My availability" };

export default async function MyAvailabilityPage({ searchParams }: { searchParams: Promise<{ branch?: string }> }) {
  const user = await requirePagePermission("teach:access");
  if (!user.teacherId) return <p className="text-muted-foreground">Only teachers have availability.</p>;
  const teacherId = user.teacherId;
  const { branch: requested } = await searchParams;

  const teachingBranchIds = user.roles.flatMap((r) => (r.role === "TEACHER" && r.branchId ? [r.branchId] : []));
  const data = await withRLS(user, async (tx) => {
    const branches = await tx.branch.findMany({
      where: { id: { in: teachingBranchIds }, isActive: true },
      orderBy: { name: "asc" },
      select: { id: true, name: true, code: true },
    });
    const branch = branches.find((b) => b.id === requested) ?? branches[0];
    const windows = branch ? await getAvailability(tx, teacherId, branch.id) : [];
    return { branches, branch, windows };
  });

  if (!data.branch) {
    return <p className="text-muted-foreground">You are not assigned to a branch yet. Ask your branch manager.</p>;
  }
  const others = await getOtherBranchAvailability(teacherId, data.branch.id);

  return (
    <div className="grid gap-4">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">My availability</h1>
        <p className="text-sm text-muted-foreground">
          The weekly times you can run free trials. Your branch manager turns these into bookable trial slots; class times are set on
          each batch.
        </p>
      </div>

      {data.branches.length > 1 ? (
        <nav aria-label="Branch" className="flex flex-wrap gap-2">
          {data.branches.map((b) => (
            <Link
              key={b.id}
              href={`/teach/availability?branch=${b.id}`}
              aria-current={b.id === data.branch!.id ? "page" : undefined}
              className={cn(
                "rounded-full border px-3 py-1 text-sm",
                b.id === data.branch!.id ? "border-primary bg-accent font-medium text-accent-foreground" : "hover:bg-muted",
              )}
            >
              {b.name}
            </Link>
          ))}
        </nav>
      ) : (
        <p className="text-sm font-medium">{data.branch.name}</p>
      )}

      <AvailabilityEditor
        key={data.branch.id}
        scope="self"
        teacherId={teacherId}
        branchId={data.branch.id}
        others={others}
        initial={data.windows.map((w) => ({ dayOfWeek: w.dayOfWeek, startTime: minutesToHHMM(w.startMinute), endTime: minutesToHHMM(w.endMinute) }))}
      />
    </div>
  );
}
