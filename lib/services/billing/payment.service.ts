import "server-only";
import { randomBytes, randomUUID } from "node:crypto";
import { prisma, type Db } from "@/lib/db/prisma";
import type { Prisma } from "@/lib/generated/prisma/client";
import { CHARGE_EXPIRY_MINUTES, PAYABLE_INVOICE_STATUSES, type GatewayMethodValue } from "@/lib/constants/billing";
import { writeAudit } from "@/lib/utils/audit";
import { dateFromKey, dateKeyInZone, dateKeyOfDateColumn } from "@/lib/utils/dates";
import { AppError, Errors } from "@/lib/utils/errors";
import { formatIDR, toRupiah } from "@/lib/utils/money";
import { cancelQueuedNotifications } from "@/lib/services/notifications/outbox.service";
import { getActiveGateway, getGateway } from "@/lib/services/payments";
import { markRegistrationPaidForInvoice } from "@/lib/services/registration/registration-hooks";
import { GatewayError, type GatewayProvider, type GatewayStatus } from "@/lib/services/payments/types";
import { enqueuePaymentReceived } from "./billing-notifications";
import { outstandingOf, statusForBalance } from "./invoice-math";

type Decimalish = { toString(): string };

interface LockedInvoice {
  id: string;
  status: string;
  total: Decimalish;
  amountPaid: Decimalish;
  /** Settled by credit notes / write-offs / customer credit (A/R adjustments). */
  creditedAmount: Decimalish;
  dueDate: Date;
  branchId: string;
  number: string;
  timezone: string;
}

async function lockInvoice(tx: Db, invoiceId: string): Promise<LockedInvoice> {
  const rows = await tx.$queryRaw<LockedInvoice[]>`
    select i.id, i.status::text as status, i.total, i.amount_paid as "amountPaid", i.credited_amount as "creditedAmount", i.due_date as "dueDate",
           i.branch_id as "branchId", i.number, b.timezone
      from invoices i join branches b on b.id = i.branch_id
     where i.id = ${invoiceId}::uuid
       for update of i`;
  const inv = rows[0];
  if (!inv) throw Errors.notFound("Invoice");
  return inv;
}

const isPayable = (status: string) => (PAYABLE_INVOICE_STATUSES as readonly string[]).includes(status);

/** Gateway order id: readable, unique, ≤ 50 chars (Midtrans limit). */
function makeOrderId(invoiceNumber: string) {
  return `${invoiceNumber.replace(/[^A-Za-z0-9]/g, "-")}-${randomBytes(3).toString("hex")}`.slice(0, 50);
}

// ═════════════════════════════════════════════════════════════════════════════
// Crediting an invoice
// ═════════════════════════════════════════════════════════════════════════════

/**
 * Applies a successful payment to its invoice under a row lock. Never pushes
 * amount_paid above the total (DB check): any surplus — e.g. a parent paid two open
 * checkouts — is flagged on the payment for refund/credit and audited.
 */
async function creditInvoice(tx: Db, input: { invoiceId: string; paymentId: string; amount: number; paidAt: Date }) {
  const inv = await lockInvoice(tx, input.invoiceId);
  const total = toRupiah(inv.total);
  const credited = toRupiah(inv.creditedAmount);
  const before = toRupiah(inv.amountPaid);
  const isVoid = inv.status === "VOID";

  // Cash can settle at most what credits haven't (DB check: paid + credited <= total).
  const applied = isVoid ? before : Math.max(before, Math.min(total - credited, before + input.amount));
  const overpaid = before + input.amount - applied;
  const status = isVoid
    ? "VOID"
    : statusForBalance({
        total,
        amountPaid: applied + credited,
        dueDateKey: dateKeyOfDateColumn(inv.dueDate),
        todayKey: dateKeyInZone(new Date(), inv.timezone),
      });

  await tx.invoice.update({
    where: { id: input.invoiceId },
    data: { amountPaid: applied, status, ...(status === "PAID" ? { paidAt: input.paidAt } : {}) },
  });

  if (status === "PAID") {
    await markRegistrationPaidForInvoice(tx, input.invoiceId, input.paidAt);
    await cancelQueuedNotifications(tx, "Invoice", input.invoiceId, ["INVOICE_DUE_SOON", "INVOICE_OVERDUE"]);
    await tx.payment.updateMany({
      where: { invoiceId: input.invoiceId, status: "PENDING", id: { not: input.paymentId } },
      data: { status: "CANCELLED", failureReason: "Invoice already paid" },
    });
  }
  if (overpaid > 0) {
    await tx.payment.update({
      where: { id: input.paymentId },
      data: {
        overpaidAmount: overpaid, // posted to customer credit by the ledger
        failureReason: `Overpaid by ${formatIDR(overpaid)} — refund or credit required`,
      },
    });
  }
  if (input.amount - overpaid > 0) {
    await enqueuePaymentReceived(tx, { invoiceId: input.invoiceId, paymentId: input.paymentId, amount: input.amount, paidAt: input.paidAt });
  }
  return { status, overpaid, branchId: inv.branchId };
}

/** Reverses a refunded gateway payment on the invoice balance. */
async function debitInvoice(tx: Db, input: { invoiceId: string; amount: number }) {
  const inv = await lockInvoice(tx, input.invoiceId);
  if (inv.status === "VOID") return;
  const paid = Math.max(0, toRupiah(inv.amountPaid) - input.amount);
  await tx.invoice.update({
    where: { id: input.invoiceId },
    data: {
      amountPaid: paid,
      paidAt: null,
      status: statusForBalance({
        total: toRupiah(inv.total),
        amountPaid: paid + toRupiah(inv.creditedAmount),
        dueDateKey: dateKeyOfDateColumn(inv.dueDate),
        todayKey: dateKeyInZone(new Date(), inv.timezone),
      }),
    },
  });
}

// ═════════════════════════════════════════════════════════════════════════════
// Gateway status → payment + invoice
// ═════════════════════════════════════════════════════════════════════════════

export type ApplyOutcome = "credited" | "duplicate" | "pending" | "closed" | "refunded" | "ignored";

/**
 * Idempotent state machine for one payment. The gateway is the source of truth, so a
 * locally CANCELLED/EXPIRED checkout can still become SUCCEEDED; SUCCEEDED never
 * regresses except through REFUNDED.
 */
export async function applyGatewayStatus(tx: Db, paymentId: string, s: GatewayStatus): Promise<ApplyOutcome> {
  const rows = await tx.$queryRaw<
    { status: string; amount: Decimalish; overpaid: Decimalish; invoiceId: string; externalId: string | null }[]
  >`
    select status::text as status, amount, overpaid_amount as overpaid, invoice_id as "invoiceId", external_id as "externalId"
      from payments where id = ${paymentId}::uuid for update`;
  const p = rows[0];
  if (!p) throw Errors.notFound("Payment");

  const amount = toRupiah(p.amount);
  if (s.amount !== null && s.amount !== amount) {
    throw new AppError("CONFLICT", `Amount mismatch: gateway ${s.amount}, expected ${amount}`);
  }
  const externalId = p.externalId ?? s.externalId;

  switch (s.status) {
    case "SUCCEEDED": {
      if (p.status === "SUCCEEDED") return "duplicate";
      if (p.status === "REFUNDED") return "ignored";
      const paidAt = s.paidAt ?? new Date();
      await tx.payment.update({
        where: { id: paymentId },
        data: { status: "SUCCEEDED", paidAt, feeAmount: s.feeAmount ?? 0, externalId, failureReason: null },
      });
      await creditInvoice(tx, { invoiceId: p.invoiceId, paymentId, amount, paidAt });
      return "credited";
    }
    case "PENDING":
      if (externalId !== p.externalId) await tx.payment.update({ where: { id: paymentId }, data: { externalId } });
      return "pending";
    case "FAILED":
    case "EXPIRED":
    case "CANCELLED":
      if (p.status !== "PENDING") return "ignored";
      await tx.payment.update({ where: { id: paymentId }, data: { status: s.status, externalId } });
      return "closed";
    case "REFUNDED":
      if (p.status !== "SUCCEEDED") return "ignored";
      await tx.payment.update({ where: { id: paymentId }, data: { status: "REFUNDED" } });
      // Only the part that was applied to the invoice comes off its balance.
      await debitInvoice(tx, { invoiceId: p.invoiceId, amount: amount - toRupiah(p.overpaid) });
      return "refunded";
  }
}

// ═════════════════════════════════════════════════════════════════════════════
// Starting a checkout
// ═════════════════════════════════════════════════════════════════════════════

/**
 * Creates (or re-uses) a hosted checkout for the invoice's outstanding balance.
 * The DB work commits before the gateway call — never hold a row lock across HTTP.
 * Caller authorises (public token, portal family link, or staff permission).
 */
export async function startGatewayCheckout(input: { invoiceId: string; method: GatewayMethodValue; returnUrl: string }) {
  const gateway = getActiveGateway();

  const prepared = await prisma.$transaction(async (tx) => {
    const inv = await lockInvoice(tx, input.invoiceId);
    if (!isPayable(inv.status)) {
      throw new AppError("CONFLICT", inv.status === "PAID" ? "Tagihan ini sudah lunas." : "Tagihan ini tidak dapat dibayar.");
    }
    const outstanding = outstandingOf(inv);
    if (outstanding <= 0) throw new AppError("CONFLICT", "Tagihan ini sudah lunas.");

    const reusable = await tx.payment.findFirst({
      where: {
        invoiceId: input.invoiceId,
        method: input.method,
        provider: gateway.provider,
        status: "PENDING",
        amount: outstanding,
        redirectUrl: { not: null },
        expiresAt: { gt: new Date(Date.now() + 10 * 60_000) },
      },
      select: { redirectUrl: true },
    });
    if (reusable?.redirectUrl) return { reuse: reusable.redirectUrl } as const;

    // Supersede older open checkouts for this method (also required by the partial unique index).
    await tx.payment.updateMany({
      where: { invoiceId: input.invoiceId, method: input.method, status: "PENDING", provider: { not: "MANUAL" } },
      data: { status: "CANCELLED", failureReason: "Superseded by a new checkout" },
    });

    const details = await tx.invoice.findUniqueOrThrow({
      where: { id: input.invoiceId },
      select: { guardian: { select: { fullName: true, email: true, phone: true } }, student: { select: { fullName: true } } },
    });
    const payment = await tx.payment.create({
      data: {
        invoiceId: input.invoiceId,
        branchId: inv.branchId,
        amount: outstanding,
        method: input.method,
        provider: gateway.provider,
        status: "PENDING",
        orderId: makeOrderId(inv.number),
      },
      select: { id: true, orderId: true },
    });
    return { payment, details, outstanding, number: inv.number } as const;
  });

  if ("reuse" in prepared) return { redirectUrl: prepared.reuse };

  try {
    const charge = await gateway.createCharge({
      orderId: prepared.payment.orderId,
      amount: prepared.outstanding,
      method: input.method,
      invoiceNumber: prepared.number,
      description: `RACER ${prepared.number}${prepared.details.student ? ` - ${prepared.details.student.fullName}` : ""}`,
      customer: {
        name: prepared.details.guardian.fullName,
        email: prepared.details.guardian.email,
        phone: prepared.details.guardian.phone,
      },
      expiryMinutes: CHARGE_EXPIRY_MINUTES,
      returnUrl: input.returnUrl,
    });
    await prisma.payment.update({
      where: { id: prepared.payment.id },
      data: {
        externalId: charge.externalId,
        redirectUrl: charge.redirectUrl,
        expiresAt: charge.expiresAt,
        gatewayPayload: charge.raw as Prisma.InputJsonValue,
      },
    });
    return { redirectUrl: charge.redirectUrl };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("[payments] createCharge failed", message);
    await prisma.payment.update({
      where: { id: prepared.payment.id },
      data: { status: "FAILED", failureReason: message.slice(0, 500) },
    });
    throw new AppError(
      "CONFLICT",
      error instanceof GatewayError && error.retryable
        ? "Layanan pembayaran sedang sibuk. Coba lagi dalam beberapa menit."
        : "Pembayaran belum dapat dibuat. Silakan hubungi admin RACER.",
    );
  }
}

// ═════════════════════════════════════════════════════════════════════════════
// Manual payments (cash / bank transfer at the front desk)
// ═════════════════════════════════════════════════════════════════════════════

export async function recordManualPayment(
  tx: Db,
  input: {
    invoiceId: string;
    amount: number;
    method: "CASH" | "BANK_TRANSFER";
    paidOn: string;
    reference?: string;
    receivedById: string;
  },
) {
  const inv = await lockInvoice(tx, input.invoiceId);
  if (!isPayable(inv.status)) throw Errors.conflict("This invoice is not open for payment.");
  const outstanding = outstandingOf(inv);
  if (input.amount > outstanding) {
    throw Errors.validation(`The amount exceeds the outstanding ${formatIDR(outstanding)}`, { amount: [`Max ${outstanding}`] });
  }

  const paidAt = dateFromKey(input.paidOn);
  const payment = await tx.payment.create({
    data: {
      invoiceId: input.invoiceId,
      branchId: inv.branchId,
      amount: input.amount,
      method: input.method,
      provider: "MANUAL",
      status: "SUCCEEDED",
      orderId: `MAN-${randomUUID()}`,
      paidAt,
      receivedById: input.receivedById,
      gatewayPayload: input.reference ? { reference: input.reference } : undefined,
    },
    select: { id: true },
  });
  const result = await creditInvoice(tx, { invoiceId: input.invoiceId, paymentId: payment.id, amount: input.amount, paidAt });
  return { paymentId: payment.id, ...result };
}

// ═════════════════════════════════════════════════════════════════════════════
// Webhooks & reconciliation
// ═════════════════════════════════════════════════════════════════════════════

/**
 * Single entry point for gateway notifications:
 *  1. parse + verify signature   2. store in the webhook inbox (dedupe on event key)
 *  3. apply to the payment in a transaction   4. mark processed.
 * Returns the HTTP status the gateway should see (5xx makes it retry).
 */
export async function processGatewayNotification(provider: GatewayProvider, headers: Headers, rawBody: string) {
  let n;
  try {
    n = await getGateway(provider).parseNotification({ headers, rawBody });
  } catch {
    return { status: 400, body: { error: "Malformed notification" } };
  }

  await prisma.paymentWebhookEvent.createMany({
    data: [{ provider, eventKey: n.eventKey, signatureValid: n.signatureValid, payload: (n.raw ?? {}) as Prisma.InputJsonValue }],
    skipDuplicates: true,
  });
  const event = await prisma.paymentWebhookEvent.findUniqueOrThrow({
    where: { provider_eventKey: { provider, eventKey: n.eventKey } },
    select: { id: true, processedAt: true },
  });
  if (event.processedAt) return { status: 200, body: { ok: true, duplicate: true } };

  const fail = (processingError: string) =>
    prisma.paymentWebhookEvent.update({ where: { id: event.id }, data: { processingError } });

  if (!n.signatureValid) {
    await fail("Invalid signature");
    return { status: 401, body: { error: "Invalid signature" } };
  }

  const payment = n.orderId
    ? await prisma.payment.findUnique({ where: { orderId: n.orderId }, select: { id: true, branchId: true } })
    : null;
  if (!payment) {
    await fail(`Unknown order ${n.orderId ?? "(none)"}`);
    return { status: 200, body: { ok: true, ignored: "unknown order" } }; // e.g. dashboard test notification
  }

  try {
    const outcome = await prisma.$transaction((tx) => applyGatewayStatus(tx, payment.id, n), { timeout: 20_000 });
    await prisma.paymentWebhookEvent.update({
      where: { id: event.id },
      data: { processedAt: new Date(), paymentId: payment.id, processingError: null },
    });
    return { status: 200, body: { ok: true, outcome } };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await fail(message.slice(0, 1000));
    if (error instanceof AppError) {
      // Amount mismatch etc.: needs a human, retrying won't help.
      await writeAudit({ actorId: null, branchId: payment.branchId, action: "payment.webhook_rejected", entityType: "Payment", entityId: payment.id, after: { message } });
      return { status: 200, body: { ok: false, error: message } };
    }
    return { status: 500, body: { error: "Processing failed" } };
  }
}

/**
 * Safety net for missed webhooks: asks the gateway about checkouts pending > 5 min and
 * closes local checkouts that expired long ago and the gateway doesn't know.
 */
export async function syncPendingPayments() {
  const now = Date.now();
  const pending = await prisma.payment.findMany({
    where: { status: "PENDING", provider: { not: "MANUAL" }, createdAt: { lt: new Date(now - 5 * 60_000) } },
    orderBy: { createdAt: "asc" },
    take: 100,
    select: { id: true, orderId: true, externalId: true, provider: true, expiresAt: true },
  });

  const summary = { checked: pending.length, updated: 0, expired: 0, errors: 0 };
  for (const p of pending) {
    try {
      const status = p.provider === "MOCK" ? null : await getGateway(p.provider as GatewayProvider).fetchStatus(p);
      if (status && status.status !== "PENDING") {
        const outcome = await prisma.$transaction((tx) => applyGatewayStatus(tx, p.id, status));
        if (outcome !== "ignored" && outcome !== "duplicate") summary.updated += 1;
      } else if (!status && p.expiresAt && p.expiresAt.getTime() < now - 30 * 60_000) {
        await prisma.payment.updateMany({ where: { id: p.id, status: "PENDING" }, data: { status: "EXPIRED" } });
        summary.expired += 1;
      }
    } catch (error) {
      summary.errors += 1;
      console.error(`[payments] sync ${p.orderId} failed`, error);
    }
  }
  return summary;
}
