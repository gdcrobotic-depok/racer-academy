import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { z } from "zod";
import { requirePagePermission } from "@/lib/auth/guards";
import { hasPermission } from "@/lib/auth/permissions";
import { withRLS } from "@/lib/db/with-rls";
import { scheduleSummary } from "@/lib/constants/operations";
import { findGuardiansByPhone } from "@/lib/services/people/guardian.service";
import { dateKeyInZone } from "@/lib/utils/dates";
import { toRupiah } from "@/lib/utils/money";
import { ConvertLeadWizard, type BatchOption } from "@/components/crm/convert-lead-wizard";
import { PageHeader } from "@/components/layout/page-header";

export const metadata = { title: "Convert lead" };

export default async function ConvertLeadPage({ params }: { params: Promise<{ leadId: string }> }) {
  const user = await requirePagePermission("crm:write");
  const { leadId } = await params;
  if (!z.uuid().safeParse(leadId).success) notFound();

  const data = await withRLS(user, async (tx) => {
    const lead = await tx.lead.findUnique({
      where: { id: leadId },
      select: {
        id: true,
        status: true,
        branchId: true,
        parentName: true,
        parentPhone: true,
        parentEmail: true,
        childName: true,
        schoolName: true,
        convertedStudentId: true,
        preferredCourseId: true,
        branch: { select: { timezone: true } },
        trialBookings: {
          where: { status: "ATTENDED" },
          orderBy: { attendedAt: "desc" },
          take: 1,
          select: { recommendedCourseId: true },
        },
      },
    });
    if (!lead) return null;

    const canBill = hasPermission(user.roles, "billing:write", lead.branchId);
    const [guardians, batches, plans] = await Promise.all([
      findGuardiansByPhone(tx, lead.branchId, lead.parentPhone),
      tx.classBatch.findMany({
        where: { branchId: lead.branchId, status: { in: ["PLANNED", "OPEN", "ONGOING"] } },
        orderBy: [{ course: { name: "asc" } }, { startDate: "asc" }],
        select: {
          id: true,
          code: true,
          name: true,
          capacity: true,
          startDate: true,
          courseId: true,
          course: { select: { name: true } },
          schedules: { select: { dayOfWeek: true, startMinute: true, endMinute: true } },
          _count: { select: { enrollments: { where: { status: "ACTIVE" } } } },
          sessions: {
            where: { status: "SCHEDULED", startsAt: { gte: new Date() } },
            orderBy: { startsAt: "asc" },
            take: 1,
            select: { startsAt: true },
          },
        },
      }),
      canBill
        ? tx.billingPlan.findMany({
            where: { isActive: true, OR: [{ branchId: null }, { branchId: lead.branchId }] },
            orderBy: { name: "asc" },
            select: { id: true, name: true, cycle: true, price: true, courseId: true },
          })
        : Promise.resolve([]),
    ]);
    return { lead, guardians, batches, plans };
  });

  if (!data) notFound();
  const { lead, guardians, batches, plans } = data;
  if (lead.convertedStudentId) redirect(`/students/${lead.convertedStudentId}`);
  if (lead.status !== "ATTENDED" || !hasPermission(user.roles, "students:write", lead.branchId)) {
    redirect(`/crm/leads/${lead.id}`);
  }

  const tz = lead.branch.timezone;
  const today = dateKeyInZone(new Date(), tz);
  const batchOptions: BatchOption[] = batches.map((b) => {
    const nextSession = b.sessions[0]?.startsAt;
    const batchStart = b.startDate.toISOString().slice(0, 10);
    return {
      id: b.id,
      courseId: b.courseId,
      label: `${b.course.name} · ${b.name}`,
      detail: `${b.code} · ${scheduleSummary(b.schedules) || "no schedule yet"}`,
      seatsLeft: b.capacity - b._count.enrollments,
      defaultStartDate: nextSession ? dateKeyInZone(nextSession, tz) : batchStart > today ? batchStart : today,
    };
  });

  return (
    <>
      <Link href={`/crm/leads/${lead.id}`} className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Back to lead
      </Link>
      <PageHeader
        title={`Enrol ${lead.childName}`}
        description="Creates the guardian and student records, enrols into a class and sends the welcome message."
      />
      <ConvertLeadWizard
        lead={{
          id: lead.id,
          parentName: lead.parentName,
          parentPhone: lead.parentPhone,
          parentEmail: lead.parentEmail,
          childName: lead.childName,
          schoolName: lead.schoolName,
        }}
        recommendedCourseId={lead.trialBookings[0]?.recommendedCourseId ?? lead.preferredCourseId}
        existingGuardians={guardians.map((g) => ({
          id: g.id,
          label: `${g.fullName} · ${g.phone}`,
          children: g.students.map((s) => s.student.fullName),
        }))}
        batches={batchOptions}
        plans={plans.map((p) => ({ ...p, price: toRupiah(p.price) }))}
      />
    </>
  );
}
