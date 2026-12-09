"use server";

import { revalidatePath } from "next/cache";
import { assertPermission, requireUser } from "@/lib/auth/guards";
import { branchScope } from "@/lib/auth/permissions";
import type { Db } from "@/lib/db/prisma";
import { withRLS } from "@/lib/db/with-rls";
import { scheduleLedgerSync } from "@/lib/services/accounting/ledger-sync.service";
import { createDraftInvoice, issueInvoice, voidInvoice } from "@/lib/services/billing/invoice.service";
import { recordManualPayment } from "@/lib/services/billing/payment.service";
import { changeSubscriptionStatus, createSubscription } from "@/lib/services/billing/subscription.service";
import { runAction, type ActionResult } from "@/lib/utils/action-result";
import { writeAudit } from "@/lib/utils/audit";
import { Errors } from "@/lib/utils/errors";
import { formatIDR } from "@/lib/utils/money";
import {
  invoiceIdSchema,
  manualInvoiceSchema,
  manualPaymentSchema,
  planSchema,
  subscriptionSchema,
  subscriptionStatusSchema,
  togglePlanSchema,
  voidInvoiceSchema,
} from "@/lib/validations/billing";

/**
 * Staff billing actions (BRANCH_MANAGER, FINANCE, SUPER_ADMIN via billing:write).
 * Every action authorises on the record's branch and runs under RLS.
 */

function revalidateBilling(invoiceId?: string, studentId?: string | null) {
  // Every billing change is reflected in the general ledger right after the response.
  scheduleLedgerSync();
  revalidatePath("/billing/invoices");
  revalidatePath("/billing/subscriptions");
  revalidatePath("/billing/payments");
  if (invoiceId) revalidatePath(`/billing/invoices/${invoiceId}`);
  if (studentId) revalidatePath(`/students/${studentId}`);
  revalidatePath("/portal");
}

async function invoiceScope(tx: Db, invoiceId: string) {
  const inv = await tx.invoice.findUnique({ where: { id: invoiceId }, select: { branchId: true, studentId: true } });
  if (!inv) throw Errors.notFound("Invoice");
  return inv;
}

// ── Plans ───────────────────────────────────────────────────────────────────────

export async function createPlanAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requireUser();
    const data = planSchema.parse(input);
    if (data.branchId) assertPermission(user, "billing:write", data.branchId);
    else if (!branchScope(user.roles, "billing:write").all) {
      throw Errors.forbidden("Only global finance/admin can create plans for all branches. Pick a branch.");
    }

    await withRLS(user, (tx) =>
      tx.billingPlan.create({
        data: {
          code: data.code,
          name: data.name,
          courseId: data.courseId ?? null,
          branchId: data.branchId ?? null,
          cycle: data.cycle,
          price: data.price,
          sessionsIncluded: data.sessionsIncluded ?? null,
          termMonths: data.cycle === "TERM" ? data.termMonths : null,
          registrationFee: data.registrationFee,
          taxRate: data.taxRatePercent / 100,
        },
      }),
    );
    revalidatePath("/billing/plans");
  });
}

export async function togglePlanAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requireUser();
    const data = togglePlanSchema.parse(input);
    await withRLS(user, async (tx) => {
      const plan = await tx.billingPlan.findUnique({ where: { id: data.planId }, select: { branchId: true } });
      if (!plan) throw Errors.notFound("Plan");
      if (plan.branchId) assertPermission(user, "billing:write", plan.branchId);
      else if (!branchScope(user.roles, "billing:write").all) throw Errors.forbidden();
      await tx.billingPlan.update({ where: { id: data.planId }, data: { isActive: data.isActive } });
    });
    revalidatePath("/billing/plans");
  });
}

// ── Subscriptions ───────────────────────────────────────────────────────────────

export async function createSubscriptionAction(
  input: unknown,
): Promise<ActionResult<{ subscriptionId: string; invoiceNumber: string | null }>> {
  return runAction(async () => {
    const user = await requireUser();
    const data = subscriptionSchema.parse(input);

    const result = await withRLS(user, async (tx) => {
      const e = await tx.enrollment.findUnique({
        where: { id: data.enrollmentId },
        select: { studentId: true, batch: { select: { branchId: true } } },
      });
      if (!e) throw Errors.notFound("Enrollment");
      assertPermission(user, "billing:write", e.batch.branchId);
      const created = await createSubscription(tx, data);
      return { ...created, studentId: e.studentId };
    });

    revalidateBilling(result.invoice?.invoiceId, result.studentId);
    return { subscriptionId: result.subscriptionId, invoiceNumber: result.invoice?.number ?? null };
  });
}

export async function changeSubscriptionStatusAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requireUser();
    const data = subscriptionStatusSchema.parse(input);

    const studentId = await withRLS(user, async (tx) => {
      const s = await tx.subscription.findUnique({
        where: { id: data.subscriptionId },
        select: { branchId: true, enrollment: { select: { studentId: true } } },
      });
      if (!s) throw Errors.notFound("Subscription");
      assertPermission(user, "billing:write", s.branchId);
      await changeSubscriptionStatus(tx, data.subscriptionId, data.action);
      return s.enrollment.studentId;
    });
    revalidateBilling(undefined, studentId);
  });
}

// ── Invoices ────────────────────────────────────────────────────────────────────

export async function createInvoiceAction(input: unknown): Promise<ActionResult<{ invoiceId: string; number: string | null }>> {
  return runAction(async () => {
    const user = await requireUser();
    const data = manualInvoiceSchema.parse(input);
    assertPermission(user, "billing:write", data.branchId);

    const result = await withRLS(user, async (tx) => {
      const draft = await createDraftInvoice(tx, {
        branchId: data.branchId,
        guardianId: data.guardianId,
        studentId: data.studentId,
        issueDate: data.issueDate,
        dueDate: data.dueDate,
        lines: data.lines,
        taxRate: data.taxRatePercent / 100,
        notes: data.notes,
        createdById: user.id,
      });
      const number = data.issueNow ? await issueInvoice(tx, draft.id) : null;
      return { invoiceId: draft.id, number };
    });

    revalidateBilling(result.invoiceId, data.studentId);
    return result;
  });
}

export async function issueInvoiceAction(input: unknown): Promise<ActionResult<{ number: string }>> {
  return runAction(async () => {
    const user = await requireUser();
    const { invoiceId } = invoiceIdSchema.parse(input);

    const { number, studentId } = await withRLS(user, async (tx) => {
      const inv = await invoiceScope(tx, invoiceId);
      assertPermission(user, "billing:write", inv.branchId);
      return { number: await issueInvoice(tx, invoiceId), studentId: inv.studentId };
    });
    revalidateBilling(invoiceId, studentId);
    return { number };
  });
}

export async function voidInvoiceAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requireUser();
    const data = voidInvoiceSchema.parse(input);

    const inv = await withRLS(user, async (tx) => {
      const scope = await invoiceScope(tx, data.invoiceId);
      assertPermission(user, "billing:write", scope.branchId);
      await voidInvoice(tx, data);
      return scope;
    });
    await writeAudit({
      actorId: user.id,
      branchId: inv.branchId,
      action: "invoice.void",
      entityType: "Invoice",
      entityId: data.invoiceId,
      after: { reason: data.reason },
    });
    revalidateBilling(data.invoiceId, inv.studentId);
  });
}

export async function recordManualPaymentAction(input: unknown): Promise<ActionResult<{ status: string }>> {
  return runAction(async () => {
    const user = await requireUser();
    const data = manualPaymentSchema.parse(input);

    const result = await withRLS(user, async (tx) => {
      const scope = await invoiceScope(tx, data.invoiceId);
      assertPermission(user, "billing:write", scope.branchId);
      const r = await recordManualPayment(tx, { ...data, receivedById: user.id });
      return { ...r, studentId: scope.studentId };
    });
    await writeAudit({
      actorId: user.id,
      branchId: result.branchId,
      action: "payment.manual",
      entityType: "Payment",
      entityId: result.paymentId,
      after: { invoiceId: data.invoiceId, amount: formatIDR(data.amount), method: data.method, reference: data.reference ?? null },
    });
    revalidateBilling(data.invoiceId, result.studentId);
    return { status: result.status };
  });
}
