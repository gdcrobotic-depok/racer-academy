import "server-only";
import type { Db } from "@/lib/db/prisma";
import { AR_ADJUSTMENT_PREFIX, AR_ADJUSTMENT_SOURCE } from "@/lib/constants/finance";
import { PAYABLE_INVOICE_STATUSES } from "@/lib/constants/billing";
import { cancelQueuedNotifications } from "@/lib/services/notifications/outbox.service";
import { outstandingOf, statusForBalance } from "@/lib/services/billing/invoice-math";
import { dateFromKey, dateKeyInZone, dateKeyOfDateColumn } from "@/lib/utils/dates";
import { Errors } from "@/lib/utils/errors";
import { formatIDR, toRupiah } from "@/lib/utils/money";
import type { ArAdjustmentInput } from "@/lib/validations/finance-ops";
import { assertCashAccount, nextDocumentNumber } from "./doc-helpers";
import { postJournal, reverseJournal } from "./journal.service";
import { arAdjustmentPosting } from "./posting-rules";
import { buildAging, withRunningBalance } from "./subledger-math";

/**
 * Accounts receivable on top of billing: aging, the customer card, and non-cash
 * settlements (credit notes, write-offs, customer credit applied or refunded).
 * Adjustments raise invoices.credited_amount and post to the GL in the same transaction.
 */

const OPEN_STATUSES = PAYABLE_INVOICE_STATUSES;

// ── Customer credit (overpayments) ──────────────────────────────────────────────

/** Overpayments still held for a parent: Σ overpaid on successful payments − credit applied − refunded. */
export async function customerCreditBalance(db: Db, guardianId: string): Promise<number> {
  const [overpaid, used] = await Promise.all([
    db.payment.aggregate({ where: { status: "SUCCEEDED", invoice: { guardianId } }, _sum: { overpaidAmount: true } }),
    db.arAdjustment.aggregate({
      where: { guardianId, status: "POSTED", kind: { in: ["CREDIT_APPLICATION", "CREDIT_REFUND"] } },
      _sum: { amount: true },
    }),
  ]);
  return toRupiah(overpaid._sum.overpaidAmount) - toRupiah(used._sum.amount);
}

/** Parents with unused credit, for the credit tab. */
export async function customerCredits(db: Db, opts: { branchIds?: string[] }) {
  const branch = opts.branchIds ? { branchId: { in: opts.branchIds } } : {};
  const [overpaid, used] = await Promise.all([
    db.payment.findMany({
      where: { status: "SUCCEEDED", overpaidAmount: { gt: 0 }, ...branch },
      select: { overpaidAmount: true, invoice: { select: { guardianId: true } } },
    }),
    db.arAdjustment.groupBy({
      by: ["guardianId"],
      where: { status: "POSTED", kind: { in: ["CREDIT_APPLICATION", "CREDIT_REFUND"] }, ...branch },
      _sum: { amount: true },
    }),
  ]);
  const balance = new Map<string, number>();
  for (const p of overpaid) balance.set(p.invoice.guardianId, (balance.get(p.invoice.guardianId) ?? 0) + toRupiah(p.overpaidAmount));
  for (const u of used) balance.set(u.guardianId, (balance.get(u.guardianId) ?? 0) - toRupiah(u._sum.amount));
  const ids = [...balance.entries()].filter(([, v]) => v > 0).map(([id]) => id);
  const guardians = await db.guardian.findMany({ where: { id: { in: ids } }, select: { id: true, fullName: true, phone: true, branchId: true } });
  return guardians.map((g) => ({ ...g, credit: balance.get(g.id)! })).sort((a, b) => b.credit - a.credit);
}

// ── Adjustments ─────────────────────────────────────────────────────────────────

async function lockInvoiceForAdjustment(tx: Db, invoiceId: string) {
  await tx.$queryRaw`select id from invoices where id = ${invoiceId}::uuid for update`;
  const inv = await tx.invoice.findUnique({
    where: { id: invoiceId },
    select: {
      id: true,
      number: true,
      status: true,
      branchId: true,
      guardianId: true,
      dueDate: true,
      total: true,
      amountPaid: true,
      creditedAmount: true,
      branch: { select: { timezone: true } },
    },
  });
  if (!inv) throw Errors.notFound("Invoice");
  return inv;
}

/** Re-derives the invoice status after its settled amount changed. */
async function settleInvoice(tx: Db, inv: Awaited<ReturnType<typeof lockInvoiceForAdjustment>>, credited: number) {
  const total = toRupiah(inv.total);
  const paid = toRupiah(inv.amountPaid);
  const status = statusForBalance({
    total,
    amountPaid: paid + credited,
    dueDateKey: dateKeyOfDateColumn(inv.dueDate),
    todayKey: dateKeyInZone(new Date(), inv.branch.timezone),
  });
  await tx.invoice.update({
    where: { id: inv.id },
    data: { creditedAmount: credited, status, ...(status === "PAID" ? { paidAt: new Date() } : { paidAt: null }) },
  });
  if (status === "PAID") {
    await cancelQueuedNotifications(tx, "Invoice", inv.id, ["INVOICE_DUE_SOON", "INVOICE_OVERDUE"]);
    await tx.payment.updateMany({
      where: { invoiceId: inv.id, status: "PENDING" },
      data: { status: "CANCELLED", failureReason: "Invoice settled by credit" },
    });
  }
  return status;
}

export async function createArAdjustment(tx: Db, input: ArAdjustmentInput & { actorId: string }) {
  let branchId: string;
  let guardianId: string;
  let invoiceLabel = "";
  let invoice: Awaited<ReturnType<typeof lockInvoiceForAdjustment>> | null = null;

  if (input.kind === "CREDIT_REFUND") {
    const g = await tx.guardian.findUnique({ where: { id: input.guardianId! }, select: { id: true, branchId: true, fullName: true } });
    if (!g) throw Errors.notFound("Parent");
    branchId = g.branchId;
    guardianId = g.id;
    invoiceLabel = g.fullName;
    await assertCashAccount(tx, input.cashAccountId!, "cashAccountId");
  } else {
    invoice = await lockInvoiceForAdjustment(tx, input.invoiceId!);
    if (!(OPEN_STATUSES as readonly string[]).includes(invoice.status)) throw Errors.conflict(`Invoice ${invoice.number} is not open.`);
    const outstanding = outstandingOf(invoice);
    if (input.amount > outstanding) {
      throw Errors.validation(`More than the outstanding ${formatIDR(outstanding)}`, { amount: [`Max ${outstanding}`] });
    }
    branchId = invoice.branchId;
    guardianId = invoice.guardianId;
    invoiceLabel = invoice.number;
  }

  if (input.kind === "CREDIT_APPLICATION" || input.kind === "CREDIT_REFUND") {
    // Serialise uses of one parent's credit.
    await tx.$queryRaw`select id from guardians where id = ${guardianId}::uuid for update`;
    const available = await customerCreditBalance(tx, guardianId);
    if (input.amount > available) {
      throw Errors.validation(`The parent has only ${formatIDR(available)} of credit`, { amount: [`Max ${available}`] });
    }
  }

  const number = await nextDocumentNumber(tx, AR_ADJUSTMENT_PREFIX[input.kind], branchId, input.adjustmentDate);
  const adjustment = await tx.arAdjustment.create({
    data: {
      number,
      branchId,
      guardianId,
      invoiceId: invoice?.id ?? null,
      kind: input.kind,
      adjustmentDate: dateFromKey(input.adjustmentDate),
      amount: input.amount,
      reason: input.reason,
      cashAccountId: input.kind === "CREDIT_REFUND" ? input.cashAccountId! : null,
      createdById: input.actorId,
    },
    select: { id: true, number: true },
  });

  if (invoice) await settleInvoice(tx, invoice, toRupiah(invoice.creditedAmount) + input.amount);

  await postJournal(tx, {
    branchId,
    entryDate: input.adjustmentDate,
    description: `${number} ${invoiceLabel}: ${input.reason}`,
    sourceType: AR_ADJUSTMENT_SOURCE[input.kind],
    lines: arAdjustmentPosting({ kind: input.kind, amount: input.amount, cashAccountId: input.cashAccountId }),
    arAdjustmentId: adjustment.id,
    invoiceId: invoice?.id ?? null,
    createdById: input.actorId,
    mode: "manual",
  });
  return adjustment;
}

export async function voidArAdjustment(tx: Db, input: { id: string; reason: string; voidOn: string; actorId: string }) {
  await tx.$queryRaw`select id from ar_adjustments where id = ${input.id}::uuid for update`;
  const adj = await tx.arAdjustment.findUnique({
    where: { id: input.id },
    select: {
      status: true,
      kind: true,
      amount: true,
      invoiceId: true,
      guardianId: true,
      journalEntries: { where: { status: "POSTED", sourceType: { not: "REVERSAL" } }, select: { id: true } },
    },
  });
  if (!adj) throw Errors.notFound("Adjustment");
  if (adj.status === "VOID") return;

  if (adj.invoiceId) {
    const inv = await lockInvoiceForAdjustment(tx, adj.invoiceId);
    if (inv.status === "VOID") throw Errors.conflict("The invoice is void.");
    await settleInvoice(tx, inv, Math.max(0, toRupiah(inv.creditedAmount) - toRupiah(adj.amount)));
  }
  // Voiding a credit application or refund simply restores the parent's credit balance.
  for (const e of adj.journalEntries) {
    await reverseJournal(tx, { entryId: e.id, reverseOn: input.voidOn, reason: `Voided: ${input.reason}`, actorId: input.actorId, mode: "manual" });
  }
  await tx.arAdjustment.update({ where: { id: input.id }, data: { status: "VOID", voidedAt: new Date(), voidReason: input.reason } });
}

// ── Queries ─────────────────────────────────────────────────────────────────────

export async function listArAdjustments(db: Db, opts: { branchIds?: string[]; from: string; to: string }) {
  return db.arAdjustment.findMany({
    where: {
      ...(opts.branchIds ? { branchId: { in: opts.branchIds } } : {}),
      adjustmentDate: { gte: dateFromKey(opts.from), lte: dateFromKey(opts.to) },
    },
    orderBy: [{ adjustmentDate: "desc" }, { number: "desc" }],
    take: 300,
    select: {
      id: true,
      number: true,
      kind: true,
      adjustmentDate: true,
      amount: true,
      reason: true,
      status: true,
      voidReason: true,
      branch: { select: { code: true } },
      guardian: { select: { id: true, fullName: true } },
      invoice: { select: { id: true, number: true } },
      cashAccount: { select: { name: true } },
      createdBy: { select: { fullName: true } },
      journalEntries: { orderBy: { createdAt: "asc" }, select: { id: true, number: true } },
    },
  });
}

/** Open invoices for the adjustment form (number, parent, outstanding). */
export async function openInvoices(db: Db, opts: { branchIds?: string[] }) {
  const rows = await db.invoice.findMany({
    where: { status: { in: [...OPEN_STATUSES] }, ...(opts.branchIds ? { branchId: { in: opts.branchIds } } : {}) },
    orderBy: [{ dueDate: "asc" }],
    take: 1000,
    select: {
      id: true,
      number: true,
      dueDate: true,
      total: true,
      amountPaid: true,
      creditedAmount: true,
      guardian: { select: { id: true, fullName: true } },
    },
  });
  return rows.map((r) => ({
    id: r.id,
    number: r.number,
    guardianId: r.guardian.id,
    guardianName: r.guardian.fullName,
    dueDate: dateKeyOfDateColumn(r.dueDate),
    outstanding: outstandingOf(r),
  }));
}

export async function arAgingDetail(db: Db, opts: { branchIds?: string[]; today: string }) {
  const invoices = await db.invoice.findMany({
    where: { status: { in: [...OPEN_STATUSES] }, ...(opts.branchIds ? { branchId: { in: opts.branchIds } } : {}) },
    select: {
      id: true,
      number: true,
      dueDate: true,
      total: true,
      amountPaid: true,
      creditedAmount: true,
      guardian: { select: { id: true, fullName: true } },
    },
  });
  return buildAging(
    invoices.map((i) => ({
      partyId: i.guardian.id,
      partyName: i.guardian.fullName,
      documentId: i.id,
      number: i.number,
      dueDate: dateKeyOfDateColumn(i.dueDate),
      outstanding: outstandingOf(i),
    })),
    opts.today,
  );
}

/**
 * Customer card: every invoice (charge) and every settlement (cash applied, refund,
 * credit note, write-off, credit applied) with a running A/R balance, plus the
 * parent's unused credit.
 */
export async function customerCard(db: Db, opts: { guardianId: string; branchIds?: string[] }) {
  const branch = opts.branchIds ? { branchId: { in: opts.branchIds } } : {};
  const [guardian, invoices, payments, adjustments, credit] = await Promise.all([
    db.guardian.findUnique({
      where: { id: opts.guardianId },
      select: {
        id: true,
        fullName: true,
        phone: true,
        email: true,
        branch: { select: { name: true } },
        students: { select: { student: { select: { id: true, fullName: true, studentCode: true } } } },
      },
    }),
    db.invoice.findMany({
      where: { guardianId: opts.guardianId, ...branch, status: { notIn: ["DRAFT", "VOID"] } },
      select: { id: true, number: true, issueDate: true, dueDate: true, total: true, amountPaid: true, creditedAmount: true, status: true },
    }),
    db.payment.findMany({
      where: { invoice: { guardianId: opts.guardianId }, ...branch, status: { in: ["SUCCEEDED", "REFUNDED"] }, paidAt: { not: null } },
      select: { id: true, orderId: true, amount: true, overpaidAmount: true, method: true, status: true, paidAt: true, updatedAt: true, invoice: { select: { number: true } } },
    }),
    db.arAdjustment.findMany({
      where: { guardianId: opts.guardianId, ...branch, status: "POSTED" },
      select: { id: true, number: true, kind: true, adjustmentDate: true, amount: true, reason: true, invoice: { select: { number: true } } },
    }),
    customerCreditBalance(db, opts.guardianId),
  ]);
  if (!guardian) return null;

  type Row = { date: string; kind: string; ref: string; detail: string; charge: number; credit: number; href?: string };
  const rows: Row[] = [
    ...invoices.map((i) => ({
      date: dateKeyOfDateColumn(i.issueDate),
      kind: "Invoice",
      ref: i.number,
      detail: `due ${dateKeyOfDateColumn(i.dueDate)}`,
      charge: toRupiah(i.total),
      credit: 0,
      href: `/billing/invoices/${i.id}`,
    })),
    ...payments.flatMap((p) => {
      const applied = toRupiah(p.amount) - toRupiah(p.overpaidAmount);
      const out: Row[] = [
        {
          date: dateKeyInZone(p.paidAt!, "Asia/Jakarta"),
          kind: "Payment",
          ref: p.invoice.number,
          detail: `${p.method.toLowerCase().replace("_", " ")}${toRupiah(p.overpaidAmount) ? ` · ${formatIDR(toRupiah(p.overpaidAmount))} to credit` : ""}`,
          charge: 0,
          credit: applied,
        },
      ];
      if (p.status === "REFUNDED") {
        out.push({ date: dateKeyInZone(p.updatedAt, "Asia/Jakarta"), kind: "Refund", ref: p.invoice.number, detail: p.orderId, charge: applied, credit: 0 });
      }
      return out;
    }),
    ...adjustments
      .filter((a) => a.kind !== "CREDIT_REFUND") // affects credit, not A/R
      .map((a) => ({
        date: dateKeyOfDateColumn(a.adjustmentDate),
        kind: a.kind === "CREDIT_NOTE" ? "Credit note" : a.kind === "WRITE_OFF" ? "Write-off" : "Credit applied",
        ref: a.number,
        detail: `${a.invoice?.number ?? ""} · ${a.reason}`,
        charge: 0,
        credit: toRupiah(a.amount),
      })),
  ];
  const entries = withRunningBalance(rows);
  return {
    guardian,
    entries,
    balance: entries.at(-1)?.balance ?? 0,
    openInvoices: invoices.filter((i) => (OPEN_STATUSES as readonly string[]).includes(i.status)).map((i) => ({ ...i, outstanding: outstandingOf(i) })),
    credit,
    creditRefunds: adjustments.filter((a) => a.kind === "CREDIT_REFUND"),
  };
}
