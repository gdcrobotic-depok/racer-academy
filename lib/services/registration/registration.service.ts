import "server-only";
import type { Db } from "@/lib/db/prisma";
import { DAY_SHORT_ID, scheduleSummary } from "@/lib/constants/operations";
import { REGISTRABLE_BATCH_STATUSES, type RegistrationStatusValue } from "@/lib/constants/registration";
import { dateKeyInZone, dateKeyOfDateColumn, DEFAULT_TIMEZONE } from "@/lib/utils/dates";
import { AppError, Errors } from "@/lib/utils/errors";
import { toRupiah } from "@/lib/utils/money";
import { billSubscription } from "@/lib/services/billing/recurring-billing.service";
import { createSubscription } from "@/lib/services/billing/subscription.service";
import { voidInvoice } from "@/lib/services/billing/invoice.service";
import { outstandingOf } from "@/lib/services/billing/invoice-math";
import { recordManualPayment } from "@/lib/services/billing/payment.service";
import { enrollStudent, withdrawEnrollment } from "@/lib/services/operations/batch.service";
import { nextStudentCode } from "@/lib/services/people/student.service";

type BranchFilter = { branchId?: { in: string[] } };

// ═════════════════════════════════════════════════════════════════════════════
// Catalogue: classes a parent can register for
// ═════════════════════════════════════════════════════════════════════════════

export interface RegistrablePlanDto {
  id: string;
  name: string;
  cycle: string;
  price: number;
  registrationFee: number;
  termMonths: number | null;
  sessionsIncluded: number | null;
}

export interface RegistrableClassDto {
  batchId: string;
  branchId: string;
  batchName: string;
  courseName: string;
  courseDescription: string | null;
  minAge: number;
  maxAge: number;
  schedule: string;
  startDate: string; // YYYY-MM-DD — the later of the batch start and today
  seatsLeft: number;
  plans: RegistrablePlanDto[];
}

/**
 * Open, unfinished, non-school batches with a free seat and at least one active price
 * plan for their course. Used by the public form and re-checked on submit.
 */
export async function listRegistrableClasses(db: Db, opts: { branchId?: string; batchId?: string } = {}) {
  const today = dateKeyInZone(new Date(), DEFAULT_TIMEZONE);
  const batches = await db.classBatch.findMany({
    where: {
      ...(opts.branchId ? { branchId: opts.branchId } : {}),
      ...(opts.batchId ? { id: opts.batchId } : {}),
      status: { in: [...REGISTRABLE_BATCH_STATUSES] },
      schoolContractId: null,
      branch: { isActive: true },
      course: { isActive: true },
      OR: [{ endDate: null }, { endDate: { gte: new Date(`${today}T00:00:00Z`) } }],
    },
    orderBy: [{ course: { minAge: "asc" } }, { startDate: "asc" }],
    select: {
      id: true,
      name: true,
      branchId: true,
      capacity: true,
      startDate: true,
      courseId: true,
      branch: { select: { timezone: true } },
      course: { select: { name: true, description: true, minAge: true, maxAge: true } },
      schedules: { select: { dayOfWeek: true, startMinute: true, endMinute: true, effectiveTo: true } },
      _count: { select: { enrollments: { where: { status: "ACTIVE" } } } },
    },
  });
  if (batches.length === 0) return [];

  const plans = await db.billingPlan.findMany({
    where: { isActive: true, courseId: { in: [...new Set(batches.map((b) => b.courseId))] } },
    orderBy: [{ price: "asc" }],
    select: {
      id: true,
      name: true,
      cycle: true,
      price: true,
      registrationFee: true,
      termMonths: true,
      sessionsIncluded: true,
      courseId: true,
      branchId: true,
    },
  });

  const result: RegistrableClassDto[] = [];
  for (const b of batches) {
    const seatsLeft = b.capacity - b._count.enrollments;
    if (seatsLeft <= 0) continue;
    const batchPlans = plans
      .filter((p) => p.courseId === b.courseId && (p.branchId === null || p.branchId === b.branchId))
      .map((p) => ({
        id: p.id,
        name: p.name,
        cycle: p.cycle,
        price: toRupiah(p.price),
        registrationFee: toRupiah(p.registrationFee),
        termMonths: p.termMonths,
        sessionsIncluded: p.sessionsIncluded,
      }));
    if (batchPlans.length === 0) continue;

    const branchToday = dateKeyInZone(new Date(), b.branch.timezone);
    const batchStart = dateKeyOfDateColumn(b.startDate);
    const activeRules = b.schedules.filter((s) => !s.effectiveTo || dateKeyOfDateColumn(s.effectiveTo) >= branchToday);
    result.push({
      batchId: b.id,
      branchId: b.branchId,
      batchName: b.name,
      courseName: b.course.name,
      courseDescription: b.course.description,
      minAge: b.course.minAge,
      maxAge: b.course.maxAge,
      schedule: scheduleSummary(activeRules, DAY_SHORT_ID),
      startDate: batchStart > branchToday ? batchStart : branchToday,
      seatsLeft,
      plans: batchPlans,
    });
  }
  return result;
}

// ═════════════════════════════════════════════════════════════════════════════
// Creating a registration
// ═════════════════════════════════════════════════════════════════════════════

export interface CreateRegistrationInput {
  branchId: string;
  parentName: string;
  parentPhone: string; // E.164
  parentEmail?: string;
  childName: string;
  childAge: number;
  batchId: string;
  planId: string;
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
}

/**
 * Guardian (re-used when the same name + number already exists in the branch) →
 * student (INACTIVE until paid) → enrolment (holds the seat) → subscription → first
 * invoice. One transaction: a full class or a bad plan rolls everything back.
 */
export async function createRegistration(tx: Db, input: CreateRegistrationInput) {
  const [cls] = await listRegistrableClasses(tx, { batchId: input.batchId });
  if (!cls || cls.branchId !== input.branchId) {
    throw Errors.validation("Kelas ini sudah penuh atau tidak tersedia. Silakan pilih kelas lain.", { batchId: ["Tidak tersedia"] });
  }
  if (!cls.plans.some((p) => p.id === input.planId)) {
    throw Errors.validation("Paket pembayaran tidak tersedia untuk kelas ini.", { planId: ["Pilih paket lain"] });
  }
  if (input.childAge < cls.minAge || input.childAge > cls.maxAge) {
    throw Errors.validation(`Kelas ini untuk usia ${cls.minAge}–${cls.maxAge} tahun.`, { childAge: ["Usia tidak sesuai kelas"] });
  }

  // ── Guardian ────────────────────────────────────────────────────────────────
  const existing = await tx.guardian.findFirst({
    where: { branchId: input.branchId, phone: input.parentPhone, fullName: { equals: input.parentName, mode: "insensitive" } },
    select: { id: true, email: true },
  });
  let guardianId: string;
  if (existing) {
    guardianId = existing.id;
    if (!existing.email && input.parentEmail) {
      await tx.guardian.update({ where: { id: existing.id }, data: { email: input.parentEmail } });
    }
  } else {
    const g = await tx.guardian.create({
      data: { branchId: input.branchId, fullName: input.parentName, phone: input.parentPhone, email: input.parentEmail || null },
      select: { id: true },
    });
    guardianId = g.id;
  }

  // ── Student (inactive until the first invoice is paid) ──────────────────────
  const studentCode = await nextStudentCode(tx, input.branchId);
  const student = await tx.student.create({
    data: {
      branchId: input.branchId,
      studentCode,
      fullName: input.childName,
      status: "INACTIVE",
      notes: `Daftar online, usia ${input.childAge} tahun saat mendaftar.`,
      guardians: { create: { guardianId, relationship: "PARENT", isPrimary: true, isBillingContact: true } },
    },
    select: { id: true },
  });

  // ── Enrolment + billing ─────────────────────────────────────────────────────
  const enrollment = await enrollStudent(tx, { batchId: input.batchId, studentId: student.id, startDate: cls.startDate });
  const { subscriptionId } = await createSubscription(tx, {
    enrollmentId: enrollment.id,
    planId: input.planId,
    guardianId,
    startDate: cls.startDate,
    discountPercent: 0,
    paymentTermDays: 7,
    billNow: false,
  });
  // A class that starts later still needs its first invoice now, to pay at sign-up.
  const invoice = await billSubscription(tx, subscriptionId, { force: true });
  if (!invoice) throw new AppError("INTERNAL", "Tagihan pendaftaran gagal dibuat.");

  const registration = await tx.registration.create({
    data: {
      branchId: input.branchId,
      parentName: input.parentName,
      parentPhone: input.parentPhone,
      parentEmail: input.parentEmail || null,
      childName: input.childName,
      childAge: input.childAge,
      batchId: input.batchId,
      planId: input.planId,
      guardianId,
      studentId: student.id,
      enrollmentId: enrollment.id,
      invoiceId: invoice.invoiceId,
      consentAt: new Date(),
      utmSource: input.utmSource || null,
      utmMedium: input.utmMedium || null,
      utmCampaign: input.utmCampaign || null,
    },
    select: { id: true, publicToken: true },
  });

  return { ...registration, studentCode, invoiceNumber: invoice.number, invoiceId: invoice.invoiceId };
}

// ═════════════════════════════════════════════════════════════════════════════
// Transfer proofs
// ═════════════════════════════════════════════════════════════════════════════

/** Locks the registration and returns what the upload needs; throws a parent-facing message. */
export async function lockRegistrationForProof(tx: Db, publicToken: string) {
  const rows = await tx.$queryRaw<{ id: string; status: string; invoiceId: string }[]>`
    select id, status::text as status, invoice_id as "invoiceId"
      from registrations where public_token = ${publicToken} for update`;
  const reg = rows[0];
  if (!reg) throw new AppError("NOT_FOUND", "Pendaftaran tidak ditemukan.");
  if (reg.status === "PAID") throw new AppError("CONFLICT", "Pembayaran sudah lunas.");
  if (reg.status === "CANCELLED") throw new AppError("CONFLICT", "Pendaftaran ini sudah dibatalkan. Hubungi admin RACER.");
  if (reg.status === "WAITING_VERIFICATION") throw new AppError("CONFLICT", "Bukti transfer sebelumnya masih diverifikasi.");

  const inv = await tx.invoice.findUniqueOrThrow({
    where: { id: reg.invoiceId },
    select: { total: true, amountPaid: true, creditedAmount: true },
  });
  const outstanding = outstandingOf(inv);
  if (outstanding <= 0) throw new AppError("CONFLICT", "Pembayaran sudah lunas.");
  return { id: reg.id, outstanding };
}

export async function addTransferProof(
  tx: Db,
  input: { registrationId: string; amount: number; payerName: string; bankName: string; transferredOn: string; fileName: string; mimeType: string },
) {
  await tx.registrationTransferProof.create({
    data: {
      registrationId: input.registrationId,
      payerName: input.payerName,
      bankName: input.bankName,
      transferredOn: new Date(`${input.transferredOn}T00:00:00Z`),
      amount: input.amount,
      fileName: input.fileName,
      mimeType: input.mimeType,
    },
  });
  await tx.registration.update({ where: { id: input.registrationId }, data: { status: "WAITING_VERIFICATION" } });
}

async function lockProof(tx: Db, proofId: string) {
  const rows = await tx.$queryRaw<{ id: string; status: string; registrationId: string }[]>`
    select id, status::text as status, registration_id as "registrationId"
      from registration_transfer_proofs where id = ${proofId}::uuid for update`;
  const proof = rows[0];
  if (!proof) throw Errors.notFound("Transfer proof");
  if (proof.status !== "PENDING") throw Errors.conflict("This proof was already reviewed.");
  return proof;
}

/** Approving records a BANK_TRANSFER payment for the outstanding balance; the paid hook does the rest. */
export async function approveTransferProof(tx: Db, proofId: string, actorId: string) {
  const proof = await lockProof(tx, proofId);
  const details = await tx.registrationTransferProof.findUniqueOrThrow({
    where: { id: proofId },
    select: {
      payerName: true,
      bankName: true,
      transferredOn: true,
      registration: {
        select: {
          invoiceId: true,
          invoice: { select: { total: true, amountPaid: true, creditedAmount: true } },
        },
      },
    },
  });
  const outstanding = outstandingOf(details.registration.invoice);
  if (outstanding <= 0) throw Errors.conflict("The invoice is already paid.");

  const payment = await recordManualPayment(tx, {
    invoiceId: details.registration.invoiceId,
    amount: outstanding,
    method: "BANK_TRANSFER",
    paidOn: dateKeyOfDateColumn(details.transferredOn),
    reference: `Bukti transfer ${details.bankName} a.n. ${details.payerName}`,
    receivedById: actorId,
  });
  await tx.registrationTransferProof.update({
    where: { id: proof.id },
    data: { status: "APPROVED", reviewedById: actorId, reviewedAt: new Date(), paymentId: payment.paymentId },
  });
  return { paymentId: payment.paymentId, registrationId: proof.registrationId };
}

export async function rejectTransferProof(tx: Db, proofId: string, reason: string, actorId: string) {
  const proof = await lockProof(tx, proofId);
  await tx.registrationTransferProof.update({
    where: { id: proof.id },
    data: { status: "REJECTED", rejectReason: reason, reviewedById: actorId, reviewedAt: new Date() },
  });
  await tx.registration.updateMany({
    where: { id: proof.registrationId, status: "WAITING_VERIFICATION" },
    data: { status: "PENDING_PAYMENT" },
  });
  return { registrationId: proof.registrationId };
}

// ═════════════════════════════════════════════════════════════════════════════
// Cancelling
// ═════════════════════════════════════════════════════════════════════════════

/** Frees the seat: voids the unpaid invoice, withdraws the enrolment (ends billing). */
export async function cancelRegistration(tx: Db, input: { registrationId: string; reason: string; actorId: string }) {
  const rows = await tx.$queryRaw<{ status: string; invoiceId: string; enrollmentId: string }[]>`
    select status::text as status, invoice_id as "invoiceId", enrollment_id as "enrollmentId"
      from registrations where id = ${input.registrationId}::uuid for update`;
  const reg = rows[0];
  if (!reg) throw Errors.notFound("Registration");
  if (reg.status === "CANCELLED") return;
  if (reg.status === "PAID") throw Errors.conflict("A paid registration cannot be cancelled here — withdraw the student from the class instead.");

  await voidInvoice(tx, { invoiceId: reg.invoiceId, reason: `Pendaftaran dibatalkan: ${input.reason}` });
  await withdrawEnrollment(tx, { enrollmentId: reg.enrollmentId, reason: `Pendaftaran dibatalkan: ${input.reason}` });
  await tx.registrationTransferProof.updateMany({
    where: { registrationId: input.registrationId, status: "PENDING" },
    data: { status: "REJECTED", rejectReason: "Pendaftaran dibatalkan", reviewedById: input.actorId, reviewedAt: new Date() },
  });
  await tx.registration.update({
    where: { id: input.registrationId },
    data: { status: "CANCELLED", cancelledAt: new Date(), cancelReason: input.reason, cancelledById: input.actorId },
  });
}

// ═════════════════════════════════════════════════════════════════════════════
// Queries
// ═════════════════════════════════════════════════════════════════════════════

export async function listRegistrations(
  db: Db,
  opts: { branchFilter: BranchFilter; q?: string; status?: RegistrationStatusValue; page: number; pageSize: number },
) {
  const where = {
    ...opts.branchFilter,
    ...(opts.status ? { status: opts.status } : {}),
    ...(opts.q
      ? {
          OR: [
            { parentName: { contains: opts.q, mode: "insensitive" as const } },
            { childName: { contains: opts.q, mode: "insensitive" as const } },
            { parentPhone: { contains: opts.q.replace(/\D/g, "") || opts.q } },
          ],
        }
      : {}),
  };
  const [rows, total, waiting] = await Promise.all([
    db.registration.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (opts.page - 1) * opts.pageSize,
      take: opts.pageSize,
      select: {
        id: true,
        parentName: true,
        parentPhone: true,
        childName: true,
        childAge: true,
        status: true,
        createdAt: true,
        branch: { select: { code: true } },
        batch: { select: { code: true, course: { select: { name: true } } } },
        plan: { select: { name: true } },
        invoice: { select: { number: true, total: true } },
      },
    }),
    db.registration.count({ where }),
    db.registration.count({ where: { ...opts.branchFilter, status: "WAITING_VERIFICATION" } }),
  ]);
  return { rows, total, waiting };
}

export async function getRegistrationDetail(db: Db, registrationId: string) {
  return db.registration.findUnique({
    where: { id: registrationId },
    select: {
      id: true,
      branchId: true,
      publicToken: true,
      parentName: true,
      parentPhone: true,
      parentEmail: true,
      childName: true,
      childAge: true,
      status: true,
      createdAt: true,
      paidAt: true,
      cancelledAt: true,
      cancelReason: true,
      utmSource: true,
      utmCampaign: true,
      branch: { select: { name: true, timezone: true } },
      batch: { select: { id: true, code: true, name: true, course: { select: { name: true } } } },
      plan: { select: { name: true, cycle: true } },
      student: { select: { id: true, studentCode: true, fullName: true, status: true } },
      guardian: { select: { id: true, fullName: true } },
      invoice: {
        select: { id: true, number: true, status: true, total: true, amountPaid: true, creditedAmount: true, dueDate: true },
      },
      cancelledBy: { select: { fullName: true } },
      proofs: {
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          payerName: true,
          bankName: true,
          transferredOn: true,
          amount: true,
          mimeType: true,
          status: true,
          rejectReason: true,
          reviewedAt: true,
          createdAt: true,
          reviewedBy: { select: { fullName: true } },
        },
      },
    },
  });
}

/** Everything the public status page shows, looked up by the 256-bit token. */
export async function getPublicRegistration(db: Db, publicToken: string) {
  return db.registration.findUnique({
    where: { publicToken },
    select: {
      parentName: true,
      childName: true,
      status: true,
      branch: { select: { name: true, timezone: true } },
      batch: {
        select: {
          name: true,
          course: { select: { name: true } },
          schedules: { select: { dayOfWeek: true, startMinute: true, endMinute: true } },
        },
      },
      enrollment: { select: { startDate: true } },
      plan: { select: { name: true } },
      student: { select: { studentCode: true } },
      invoice: {
        select: {
          number: true,
          status: true,
          publicToken: true,
          total: true,
          amountPaid: true,
          creditedAmount: true,
          dueDate: true,
          paidAt: true,
          items: { orderBy: { sortOrder: "asc" }, select: { description: true, amount: true } },
        },
      },
      proofs: {
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { status: true, rejectReason: true, createdAt: true, bankName: true, payerName: true },
      },
    },
  });
}

export async function getTransferAccount(db: Db) {
  const s = await db.registrationSettings.findUnique({
    where: { id: 1 },
    select: { bankName: true, accountNumber: true, accountName: true },
  });
  return s?.bankName && s.accountNumber && s.accountName
    ? { bankName: s.bankName, accountNumber: s.accountNumber, accountName: s.accountName }
    : null;
}
