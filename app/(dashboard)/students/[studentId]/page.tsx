import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Pencil } from "lucide-react";
import { z } from "zod";
import { requirePagePermission } from "@/lib/auth/guards";
import { hasPermission } from "@/lib/auth/permissions";
import { withRLS } from "@/lib/db/with-rls";
import { loadStudentProfile } from "@/lib/services/people/student-profile.loader";
import { dateKeyInZone } from "@/lib/utils/dates";
import { toRupiah } from "@/lib/utils/money";
import { StudentProfile } from "@/components/students/student-profile";
import type { StudentBillingProps } from "@/components/students/student-billing";
import { Button } from "@/components/ui/button";

export const metadata = { title: "Student" };

export default async function StudentPage({ params }: { params: Promise<{ studentId: string }> }) {
  const user = await requirePagePermission("students:read");
  const { studentId } = await params;
  if (!z.uuid().safeParse(studentId).success) notFound();

  const result = await withRLS(user, async (tx) => {
    const data = await loadStudentProfile(tx, studentId);
    if (!data) return null;
    const plans = hasPermission(user.roles, "billing:write", data.student.branchId)
      ? await tx.billingPlan.findMany({
          where: { isActive: true, OR: [{ branchId: null }, { branchId: data.student.branchId }] },
          orderBy: { name: "asc" },
          select: { id: true, name: true, cycle: true, price: true, courseId: true },
        })
      : [];
    return { data, plans };
  });
  if (!result) notFound();
  const { data, plans } = result;

  const branchId = data.student.branchId;
  const canManage = hasPermission(user.roles, "students:write", branchId);
  const billing: StudentBillingProps | undefined = hasPermission(user.roles, "billing:read", branchId)
    ? {
        canWrite: hasPermission(user.roles, "billing:write", branchId),
        plans: plans.map((p) => ({ ...p, price: toRupiah(p.price) })),
        today: dateKeyInZone(new Date(), data.student.branch.timezone),
      }
    : undefined;

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <Link href="/students" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-4" /> Students
        </Link>
        {canManage ? (
          <Button asChild size="sm" variant="outline">
            <Link href={`/students/${data.student.id}/edit`}>
              <Pencil /> Edit student & parents
            </Link>
          </Button>
        ) : null}
      </div>
      {data.student.convertedFrom ? (
        <Link
          href={`/crm/leads/${data.student.convertedFrom.id}`}
          className="mb-2 ml-4 inline-flex text-sm text-muted-foreground hover:text-foreground"
        >
          View original lead
        </Link>
      ) : null}
      <StudentProfile data={data} canTeach={canManage} canManage={canManage} billing={billing} />
    </>
  );
}
