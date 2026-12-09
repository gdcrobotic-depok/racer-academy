import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { z } from "zod";
import { requirePagePermission } from "@/lib/auth/guards";
import { hasPermission } from "@/lib/auth/permissions";
import { withRLS } from "@/lib/db/with-rls";
import { dateKeyOfDateColumn } from "@/lib/utils/dates";
import { EditStudentForm } from "@/components/people/student-form";
import { GuardianLinks } from "@/components/people/guardian-links";
import { PageHeader } from "@/components/layout/page-header";

export const metadata = { title: "Edit student" };

export default async function EditStudentPage({ params }: { params: Promise<{ studentId: string }> }) {
  const user = await requirePagePermission("students:write");
  const studentId = z.uuid().safeParse((await params).studentId).data;
  if (!studentId) notFound();

  const s = await withRLS(user, (tx) =>
    tx.student.findFirst({
      where: { id: studentId, deletedAt: null },
      select: {
        id: true,
        branchId: true,
        studentCode: true,
        fullName: true,
        nickname: true,
        dateOfBirth: true,
        schoolName: true,
        gradeLevel: true,
        medicalNotes: true,
        notes: true,
        photoConsent: true,
        status: true,
        guardians: {
          orderBy: [{ isPrimary: "desc" }, { guardian: { fullName: "asc" } }],
          select: {
            relationship: true,
            isPrimary: true,
            isBillingContact: true,
            guardian: { select: { id: true, fullName: true, phone: true, email: true } },
          },
        },
      },
    }),
  );
  if (!s || !hasPermission(user.roles, "students:write", s.branchId)) notFound();

  return (
    <>
      <Link href={`/students/${s.id}`} className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> {s.fullName}
      </Link>
      <PageHeader title={`Edit ${s.fullName}`} description="Student details, status and parents. The student code and branch don't change." />
      <div className="grid max-w-3xl gap-6">
        <EditStudentForm
          student={{
            studentId: s.id,
            studentCode: s.studentCode,
            fullName: s.fullName,
            nickname: s.nickname ?? "",
            dateOfBirth: s.dateOfBirth ? dateKeyOfDateColumn(s.dateOfBirth) : "",
            schoolName: s.schoolName ?? "",
            gradeLevel: s.gradeLevel ?? "",
            medicalNotes: s.medicalNotes ?? "",
            notes: s.notes ?? "",
            photoConsent: s.photoConsent,
            status: s.status,
          }}
        />
        <GuardianLinks
          studentId={s.id}
          branchId={s.branchId}
          links={s.guardians.map((g) => ({
            guardianId: g.guardian.id,
            fullName: g.guardian.fullName,
            phone: g.guardian.phone,
            email: g.guardian.email,
            relationship: g.relationship,
            isPrimary: g.isPrimary,
            isBillingContact: g.isBillingContact,
          }))}
        />
      </div>
    </>
  );
}
