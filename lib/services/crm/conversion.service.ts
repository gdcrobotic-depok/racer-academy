import "server-only";
import type { Db } from "@/lib/db/prisma";
import { formatDate } from "@/lib/utils/dates";
import { Errors } from "@/lib/utils/errors";
import { toE164 } from "@/lib/utils/phone";
import type { ConvertLeadInput } from "@/lib/validations/conversion";
import { scheduleSummary } from "@/lib/constants/operations";
import { enqueueNotifications } from "@/lib/services/notifications/outbox.service";
import type { EnqueueInput } from "@/lib/services/notifications/types";
import { createSubscription } from "@/lib/services/billing/subscription.service";
import { enrollStudent } from "@/lib/services/operations/batch.service";
import { nextStudentCode } from "@/lib/services/people/student.service";
import { assertTransition } from "./lead-state";
import { transitionLead } from "./lead.service";

/**
 * Lead (ATTENDED) → Guardian + Student (+ Enrollment) in one transaction.
 * The lead row is locked so a double-submit cannot create two students.
 */
export async function convertLead(tx: Db, input: ConvertLeadInput, actorId: string) {
  const leads = await tx.$queryRaw<{ status: string; branchId: string; convertedStudentId: string | null }[]>`
    select status::text as status, branch_id as "branchId", converted_student_id as "convertedStudentId"
      from leads where id = ${input.leadId}::uuid for update`;
  const lead = leads[0];
  if (!lead) throw Errors.notFound("Lead");
  if (lead.convertedStudentId) throw Errors.conflict("This lead was already converted.");
  assertTransition(lead.status as "ATTENDED", "CONVERTED");

  const full = await tx.lead.findUniqueOrThrow({
    where: { id: input.leadId },
    select: { parentName: true, parentPhone: true, parentEmail: true },
  });

  // ── Guardian ──────────────────────────────────────────────────────────────
  let guardianId: string;
  if (input.guardianMode === "existing") {
    // Guard explicitly: an undefined id in a Prisma `where` would match any row.
    if (!input.existingGuardianId) throw Errors.validation("Pick the existing guardian");
    const g = await tx.guardian.findFirst({
      where: { id: input.existingGuardianId, branchId: lead.branchId },
      select: { id: true },
    });
    if (!g) throw Errors.validation("Guardian not found in this branch", { existingGuardianId: ["Not found"] });
    guardianId = g.id;
  } else {
    const g = await tx.guardian.create({
      data: {
        branchId: lead.branchId,
        fullName: input.guardianName!,
        phone: toE164(input.guardianPhone!),
        email: input.guardianEmail || null,
      },
      select: { id: true },
    });
    guardianId = g.id;
  }

  // ── Student ───────────────────────────────────────────────────────────────
  const studentCode = await nextStudentCode(tx, lead.branchId);
  const student = await tx.student.create({
    data: {
      branchId: lead.branchId,
      studentCode,
      fullName: input.studentName,
      nickname: input.nickname || null,
      dateOfBirth: input.dateOfBirth ? new Date(`${input.dateOfBirth}T00:00:00Z`) : null,
      schoolName: input.schoolName || null,
      gradeLevel: input.gradeLevel || null,
      medicalNotes: input.medicalNotes || null,
      photoConsent: input.photoConsent,
      guardians: {
        create: { guardianId, relationship: input.relationship, isPrimary: true, isBillingContact: true },
      },
    },
    select: { id: true },
  });

  // ── Enrollment (optional — can be done later from the batch page) ─────────
  let enrollment: Awaited<ReturnType<typeof enrollStudent>> | null = null;
  if (input.batchId && input.startDate) {
    enrollment = await enrollStudent(tx, { batchId: input.batchId, studentId: student.id, startDate: input.startDate });
  }

  // ── Lead ──────────────────────────────────────────────────────────────────
  await tx.lead.update({
    where: { id: input.leadId },
    data: { convertedStudentId: student.id, convertedAt: new Date() },
  });
  await transitionLead(tx, {
    leadId: input.leadId,
    to: "CONVERTED",
    actorId,
    reason: `Converted to student ${studentCode}.`,
    activityType: "CONVERTED",
  });

  if (enrollment) await enqueueWelcome(tx, { studentId: student.id, enrollmentId: enrollment.id, guardianId });

  // ── Billing (optional) — first invoice goes out with the welcome message ──
  let invoiceNumber: string | null = null;
  if (enrollment && input.planId && input.startDate) {
    const billing = await createSubscription(tx, {
      enrollmentId: enrollment.id,
      planId: input.planId,
      guardianId,
      startDate: input.startDate,
      discountPercent: input.discountPercent ?? 0,
      paymentTermDays: 7,
      billNow: true,
    });
    invoiceNumber = billing.invoice?.number ?? null;
  }

  return { studentId: student.id, studentCode, invoiceNumber };
}

async function enqueueWelcome(tx: Db, ids: { studentId: string; enrollmentId: string; guardianId: string }) {
  const [guardian, enrollment] = await Promise.all([
    tx.guardian.findUniqueOrThrow({
      where: { id: ids.guardianId },
      select: { fullName: true, phone: true, email: true, whatsappOptIn: true, emailOptIn: true },
    }),
    tx.enrollment.findUniqueOrThrow({
      where: { id: ids.enrollmentId },
      select: {
        startDate: true,
        student: { select: { fullName: true, studentCode: true } },
        batch: {
          select: {
            name: true,
            branchId: true,
            branch: { select: { timezone: true } },
            course: { select: { name: true } },
            schedules: { select: { dayOfWeek: true, startMinute: true, endMinute: true } },
          },
        },
      },
    }),
  ]);

  const payload = {
    parentName: guardian.fullName,
    childName: enrollment.student.fullName,
    studentCode: enrollment.student.studentCode,
    courseName: enrollment.batch.course.name,
    batchName: enrollment.batch.name,
    startDate: formatDate(enrollment.startDate, "UTC"),
    schedule: scheduleSummary(enrollment.batch.schedules) || "-",
  };
  const base = {
    event: "ENROLLMENT_WELCOME" as const,
    payload,
    branchId: enrollment.batch.branchId,
    entityType: "Enrollment",
    entityId: ids.enrollmentId,
  };

  const jobs: EnqueueInput[] = [];
  if (guardian.whatsappOptIn) {
    jobs.push({ ...base, channel: "WHATSAPP", recipient: guardian.phone, dedupeKey: `welcome:${ids.enrollmentId}:wa` });
  }
  if (guardian.email && guardian.emailOptIn) {
    jobs.push({ ...base, channel: "EMAIL", recipient: guardian.email, dedupeKey: `welcome:${ids.enrollmentId}:email` });
  }
  await enqueueNotifications(tx, jobs);
}
