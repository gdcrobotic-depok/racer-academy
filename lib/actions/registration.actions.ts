"use server";

import { revalidatePath } from "next/cache";
import { assertPermission, requirePermission, requireUser } from "@/lib/auth/guards";
import { prisma } from "@/lib/db/prisma";
import { assertHuman } from "@/lib/security/turnstile";
import { scheduleLedgerSync } from "@/lib/services/accounting/ledger-sync.service";
import {
  approveTransferProof,
  cancelRegistration,
  createRegistration,
  rejectTransferProof,
} from "@/lib/services/registration/registration.service";
import { runAction, type ActionResult } from "@/lib/utils/action-result";
import { writeAudit } from "@/lib/utils/audit";
import { AppError, Errors } from "@/lib/utils/errors";
import { toE164 } from "@/lib/utils/phone";
import { enforceRateLimit } from "@/lib/utils/rate-limit";
import { getClientIp } from "@/lib/utils/request";
import {
  cancelRegistrationSchema,
  publicRegistrationSchema,
  registrationSettingsSchema,
  reviewProofSchema,
} from "@/lib/validations/registration";

// ═════════════════════════════════════════════════════════════════════════════
// Public (unauthenticated): validated, rate-limited and bot-checked here.
// ═════════════════════════════════════════════════════════════════════════════

export async function submitRegistrationAction(input: unknown): Promise<ActionResult<{ token: string }>> {
  return runAction(async () => {
    const ip = await getClientIp();
    await enforceRateLimit(`daftar:ip:${ip}`, 5, 600);
    const data = publicRegistrationSchema.parse(input);

    // Honeypot filled → pretend success, store nothing.
    if (data.website) throw new AppError("CONFLICT", "Pendaftaran tidak dapat diproses. Silakan hubungi admin RACER.");

    await assertHuman(data.turnstileToken, ip);
    const parentPhone = toE164(data.parentPhone);
    await enforceRateLimit(`daftar:phone:${parentPhone}`, 5, 3600);

    const reg = await prisma.$transaction(
      (tx) =>
        createRegistration(tx, {
          branchId: data.branchId,
          parentName: data.parentName,
          parentPhone,
          parentEmail: data.parentEmail || undefined,
          childName: data.childName,
          childAge: data.childAge,
          batchId: data.batchId,
          planId: data.planId,
          utmSource: data.utmSource,
          utmMedium: data.utmMedium,
          utmCampaign: data.utmCampaign,
        }),
      { timeout: 20_000 },
    );

    scheduleLedgerSync(); // the new invoice goes to the ledger
    await writeAudit({ actorId: null, branchId: data.branchId, action: "registration.create", entityType: "Registration", entityId: reg.id, after: { invoice: reg.invoiceNumber, student: reg.studentCode } });
    revalidatePath("/billing/registrations");
    return { token: reg.publicToken };
  });
}

// ═════════════════════════════════════════════════════════════════════════════
// Staff: permission-checked, then run on the service connection (the paid hook and
// enrolment changes touch tables finance users cannot write under RLS).
// ═════════════════════════════════════════════════════════════════════════════

async function registrationBranch(registrationId: string) {
  const reg = await prisma.registration.findUnique({ where: { id: registrationId }, select: { branchId: true, studentId: true, invoiceId: true } });
  if (!reg) throw Errors.notFound("Registration");
  return reg;
}

function revalidateRegistration(registrationId: string, reg: { studentId: string; invoiceId: string }) {
  scheduleLedgerSync();
  revalidatePath("/billing/registrations");
  revalidatePath(`/billing/registrations/${registrationId}`);
  revalidatePath(`/billing/invoices/${reg.invoiceId}`);
  revalidatePath("/billing/invoices");
  revalidatePath("/billing/payments");
  revalidatePath(`/students/${reg.studentId}`);
}

export async function reviewTransferProofAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requireUser();
    const data = reviewProofSchema.parse(input);

    const proof = await prisma.registrationTransferProof.findUnique({
      where: { id: data.proofId },
      select: { registrationId: true },
    });
    if (!proof) throw Errors.notFound("Transfer proof");
    const reg = await registrationBranch(proof.registrationId);
    assertPermission(user, "billing:write", reg.branchId);

    if (data.decision === "approve") {
      const res = await prisma.$transaction((tx) => approveTransferProof(tx, data.proofId, user.id), { timeout: 20_000 });
      await writeAudit({ actorId: user.id, branchId: reg.branchId, action: "registration.proof_approve", entityType: "Registration", entityId: proof.registrationId, after: { paymentId: res.paymentId } });
    } else {
      await prisma.$transaction((tx) => rejectTransferProof(tx, data.proofId, data.reason, user.id));
      await writeAudit({ actorId: user.id, branchId: reg.branchId, action: "registration.proof_reject", entityType: "Registration", entityId: proof.registrationId, after: { reason: data.reason } });
    }
    revalidateRegistration(proof.registrationId, reg);
  });
}

export async function cancelRegistrationAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requireUser();
    const data = cancelRegistrationSchema.parse(input);
    const reg = await registrationBranch(data.registrationId);
    assertPermission(user, "billing:write", reg.branchId);

    await prisma.$transaction((tx) => cancelRegistration(tx, { ...data, actorId: user.id }), { timeout: 20_000 });
    await writeAudit({ actorId: user.id, branchId: reg.branchId, action: "registration.cancel", entityType: "Registration", entityId: data.registrationId, after: { reason: data.reason } });
    revalidateRegistration(data.registrationId, reg);
  });
}

export async function saveRegistrationSettingsAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requirePermission("settings:manage");
    const data = registrationSettingsSchema.parse(input);
    const filled = [data.bankName, data.accountNumber, data.accountName].filter(Boolean).length;
    if (filled !== 0 && filled !== 3) {
      throw Errors.validation("Fill in the bank, account number and account holder — or clear all three.");
    }
    const values = {
      bankName: data.bankName || null,
      accountNumber: data.accountNumber || null,
      accountName: data.accountName || null,
      updatedById: user.id,
    };
    await prisma.registrationSettings.upsert({ where: { id: 1 }, create: { id: 1, ...values }, update: values });
    await writeAudit({ actorId: user.id, action: "registration.settings", entityType: "RegistrationSettings", entityId: "1", after: values });
    revalidatePath("/billing/registrations");
  });
}
