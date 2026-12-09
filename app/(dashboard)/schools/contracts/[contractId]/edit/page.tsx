import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { z } from "zod";
import { requirePagePermission } from "@/lib/auth/guards";
import { hasPermission } from "@/lib/auth/permissions";
import { withRLS } from "@/lib/db/with-rls";
import { getContract, parseWeeklySchedule } from "@/lib/services/schools/contract.service";
import { courseOptions, openDealOptions, schoolOptions, teacherOptions } from "@/lib/services/schools/school-page";
import { dateKeyOfDateColumn } from "@/lib/utils/dates";
import { toRupiah } from "@/lib/utils/money";
import { PageHeader } from "@/components/layout/page-header";
import { ContractForm } from "@/components/schools/contract-form";
import { Card, CardContent } from "@/components/ui/card";

export const metadata = { title: "Edit contract" };

export default async function EditContractPage({ params }: { params: Promise<{ contractId: string }> }) {
  const user = await requirePagePermission("schools:write");
  const contractId = z.uuid().safeParse((await params).contractId).data;
  if (!contractId) notFound();
  const c = await withRLS(user, (tx) => getContract(tx, contractId));
  if (!c || !hasPermission(user.roles, "schools:write", c.branchId)) notFound();
  if (c.status !== "DRAFT" && c.status !== "SENT") notFound();
  const [schools, deals, courses, teachers] = await withRLS(user, async (tx) => [
    await schoolOptions(tx, [c.branchId]),
    await openDealOptions(tx, [c.branchId]),
    await courseOptions(tx),
    await teacherOptions(tx, [c.branchId]),
  ] as const);
  // The linked deal may already be past the open stages; keep it selectable.
  const dealList = c.deal && !deals.some((d) => d.id === c.deal!.id) ? [...deals, { id: c.deal.id, label: c.deal.title, schoolId: c.schoolId }] : deals;

  return (
    <>
      <Link href={`/schools/contracts/${c.id}`} className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> {c.number}
      </Link>
      <PageHeader title={`Edit ${c.number}`} description={c.school.name} />
      <Card>
        <CardContent>
          <ContractForm
            schools={schools}
            deals={dealList}
            courses={courses}
            teachers={teachers}
            initial={{
              contractId: c.id,
              schoolId: c.schoolId,
              dealId: c.dealId ?? "",
              courseId: c.courseId,
              teacherId: c.teacherId,
              title: c.title,
              academicYear: c.academicYear,
              termLabel: c.termLabel,
              startDate: dateKeyOfDateColumn(c.startDate),
              endDate: dateKeyOfDateColumn(c.endDate),
              pricingModel: c.pricingModel,
              pricePerStudent: toRupiah(c.pricePerStudent),
              minBilledStudents: c.minBilledStudents,
              flatFee: toRupiah(c.flatFee),
              installments: c.installments,
              taxPercent: Number(c.taxPercent),
              paymentTermDays: c.paymentTermDays,
              maxStudents: c.maxStudents,
              weeklySchedule: parseWeeklySchedule(c.weeklySchedule),
              location: c.location,
              notes: c.notes,
            }}
          />
        </CardContent>
      </Card>
    </>
  );
}
