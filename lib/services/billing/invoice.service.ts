import "server-only";
import { randomUUID } from "node:crypto";
import type { Db } from "@/lib/db/prisma";
import type { InvoiceItemTypeValue, InvoiceStatusValue } from "@/lib/constants/billing";
import { dateFromKey } from "@/lib/utils/dates";
import { Errors } from "@/lib/utils/errors";
import { cancelQueuedNotifications } from "@/lib/services/notifications/outbox.service";
import { enqueueInvoiceIssued } from "./billing-notifications";
import { computeTotals, lineAmount } from "./invoice-math";

type BranchFilter = { branchId?: { in: string[] } };

export interface DraftLine {
  type: InvoiceItemTypeValue;
  description: string;
  quantity: number;
  unitPrice: number;
  discount: number;
  kitId?: string | null;
}

export interface DraftInvoiceInput {
  branchId: string;
  guardianId: string;
  studentId?: string | null;
  subscriptionId?: string | null;
  periodStart?: string | null;
  periodEnd?: string | null;
  issueDate: string;
  dueDate: string;
  lines: DraftLine[];
  taxRate: number;
  notes?: string | null;
  createdById: string | null;
}

/**
 * Always created as DRAFT (RLS only allows line items on drafts), then issued.
 * Drafts carry a placeholder number; the real gap-free number is assigned on issue.
 */
export async function createDraftInvoice(tx: Db, input: DraftInvoiceInput) {
  if (input.lines.length === 0) throw Errors.validation("Add at least one line.");
  if (input.dueDate < input.issueDate) throw Errors.validation("The due date is before the issue date.", { dueDate: ["Too early"] });

  const guardian = await tx.guardian.findFirst({ where: { id: input.guardianId, branchId: input.branchId }, select: { id: true } });
  if (!guardian) throw Errors.validation("Guardian not found in this branch", { guardianId: ["Not in branch"] });

  if (input.studentId) {
    const link = await tx.studentGuardian.findUnique({
      where: { studentId_guardianId: { studentId: input.studentId, guardianId: input.guardianId } },
      select: { studentId: true },
    });
    if (!link) throw Errors.validation("The student is not linked to this guardian", { studentId: ["Not linked"] });
  }

  let totals;
  try {
    totals = computeTotals(input.lines, input.taxRate);
  } catch {
    throw Errors.validation("A line discount is larger than the line total.");
  }
  if (totals.total <= 0) throw Errors.validation("The invoice total must be above zero.");

  return tx.invoice.create({
    data: {
      number: `DRAFT-${randomUUID().replaceAll("-", "")}`,
      branchId: input.branchId,
      guardianId: input.guardianId,
      studentId: input.studentId ?? null,
      subscriptionId: input.subscriptionId ?? null,
      status: "DRAFT",
      issueDate: dateFromKey(input.issueDate),
      dueDate: dateFromKey(input.dueDate),
      periodStart: input.periodStart ? dateFromKey(input.periodStart) : null,
      periodEnd: input.periodEnd ? dateFromKey(input.periodEnd) : null,
      ...totals,
      notes: input.notes ?? null,
      createdById: input.createdById,
      items: {
        create: input.lines.map((l, i) => ({
          type: l.type,
          description: l.description,
          quantity: l.quantity,
          unitPrice: l.unitPrice,
          discount: l.discount,
          amount: lineAmount(l),
          kitId: l.kitId ?? null,
          sortOrder: i,
        })),
      },
    },
    select: { id: true },
  });
}

/** DRAFT → PENDING: assigns INV/{BRANCH}/{YYYYMM}/{seq}, sends the invoice, schedules reminders. */
export async function issueInvoice(tx: Db, invoiceId: string): Promise<string> {
  const rows = await tx.$queryRaw<{ status: string; branchId: string; issueDate: Date }[]>`
    select status::text as status, branch_id as "branchId", issue_date as "issueDate"
      from invoices where id = ${invoiceId}::uuid for update`;
  const inv = rows[0];
  if (!inv) throw Errors.notFound("Invoice");
  if (inv.status !== "DRAFT") throw Errors.conflict("Only draft invoices can be issued.");

  const numbered = await tx.$queryRaw<{ number: string }[]>`
    select public.next_invoice_number(${inv.branchId}::uuid, ${inv.issueDate}::date) as number`;
  const number = numbered[0]!.number;

  await tx.invoice.update({ where: { id: invoiceId }, data: { status: "PENDING", number, sentAt: new Date() } });
  await enqueueInvoiceIssued(tx, invoiceId);
  return number;
}

/** Only unpaid invoices can be voided; paid ones need a refund (Module 4 reversal). */
export async function voidInvoice(tx: Db, input: { invoiceId: string; reason: string }) {
  const rows = await tx.$queryRaw<{ status: string; amountPaid: { toString(): string }; creditedAmount: { toString(): string } }[]>`
    select status::text as status, amount_paid as "amountPaid", credited_amount as "creditedAmount"
      from invoices where id = ${input.invoiceId}::uuid for update`;
  const inv = rows[0];
  if (!inv) throw Errors.notFound("Invoice");
  if (inv.status === "VOID") return;
  if (inv.status === "PAID" || Number(inv.amountPaid.toString()) > 0) {
    throw Errors.conflict("This invoice has payments. Refund them before voiding.");
  }
  if (Number(inv.creditedAmount.toString()) > 0) {
    throw Errors.conflict("This invoice has credit notes or write-offs. Void those in Finance → Receivables first.");
  }

  await tx.invoice.update({
    where: { id: input.invoiceId },
    data: { status: "VOID", voidedAt: new Date(), voidReason: input.reason },
  });
  await cancelQueuedNotifications(tx, "Invoice", input.invoiceId);
  await tx.payment.updateMany({
    where: { invoiceId: input.invoiceId, status: "PENDING" },
    data: { status: "CANCELLED", failureReason: "Invoice voided" },
  });
}

// ── Queries ─────────────────────────────────────────────────────────────────────

export async function listInvoices(
  db: Db,
  opts: {
    branchFilter: BranchFilter;
    status?: InvoiceStatusValue;
    q?: string;
    /** Inclusive date range on the issue or due date (date columns, YYYY-MM-DD). */
    from?: string;
    to?: string;
    dateBy?: "issue" | "due";
    page: number;
    pageSize: number;
  },
) {
  const range =
    opts.from || opts.to
      ? {
          [opts.dateBy === "due" ? "dueDate" : "issueDate"]: {
            ...(opts.from ? { gte: new Date(`${opts.from}T00:00:00Z`) } : {}),
            ...(opts.to ? { lte: new Date(`${opts.to}T00:00:00Z`) } : {}),
          },
        }
      : {};
  const where = {
    ...opts.branchFilter,
    ...range,
    ...(opts.status ? { status: opts.status } : {}),
    ...(opts.q
      ? {
          OR: [
            { number: { contains: opts.q, mode: "insensitive" as const } },
            { guardian: { fullName: { contains: opts.q, mode: "insensitive" as const } } },
            { student: { fullName: { contains: opts.q, mode: "insensitive" as const } } },
          ],
        }
      : {}),
  };
  const [rows, total, sums] = await Promise.all([
    db.invoice.findMany({
      where,
      orderBy: [{ issueDate: "desc" }, { createdAt: "desc" }],
      skip: (opts.page - 1) * opts.pageSize,
      take: opts.pageSize,
      select: {
        id: true,
        number: true,
        status: true,
        issueDate: true,
        dueDate: true,
        total: true,
        amountPaid: true,
        creditedAmount: true,
        branch: { select: { code: true } },
        guardian: { select: { fullName: true } },
        student: { select: { fullName: true } },
      },
    }),
    db.invoice.count({ where }),
    db.invoice.aggregate({
      where: { ...where, status: { in: ["PENDING", "PARTIALLY_PAID", "OVERDUE"] } },
      _sum: { total: true, amountPaid: true, creditedAmount: true },
    }),
  ]);
  return {
    rows,
    total,
    outstanding: Number(sums._sum.total ?? 0) - Number(sums._sum.amountPaid ?? 0) - Number(sums._sum.creditedAmount ?? 0),
  };
}

export async function getInvoiceDetail(db: Db, invoiceId: string) {
  return db.invoice.findUnique({
    where: { id: invoiceId },
    select: {
      id: true,
      number: true,
      status: true,
      branchId: true,
      issueDate: true,
      dueDate: true,
      periodStart: true,
      periodEnd: true,
      subtotal: true,
      discountTotal: true,
      taxTotal: true,
      total: true,
      amountPaid: true,
      creditedAmount: true,
      publicToken: true,
      notes: true,
      sentAt: true,
      paidAt: true,
      voidedAt: true,
      voidReason: true,
      createdAt: true,
      branch: { select: { name: true, timezone: true } },
      guardian: { select: { id: true, fullName: true, phone: true, email: true } },
      student: { select: { id: true, fullName: true, studentCode: true } },
      subscription: { select: { id: true, plan: { select: { name: true } } } },
      createdBy: { select: { fullName: true } },
      items: {
        orderBy: { sortOrder: "asc" },
        select: { id: true, type: true, description: true, quantity: true, unitPrice: true, discount: true, amount: true },
      },
      payments: {
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          amount: true,
          method: true,
          provider: true,
          status: true,
          orderId: true,
          paidAt: true,
          failureReason: true,
          createdAt: true,
          receivedBy: { select: { fullName: true } },
        },
      },
    },
  });
}

/** Everything the PDF and the public pay page render. */
export async function loadInvoiceDocument(db: Db, where: { id: string } | { publicToken: string }) {
  return db.invoice.findUnique({
    where,
    select: {
      id: true,
      number: true,
      status: true,
      issueDate: true,
      dueDate: true,
      periodStart: true,
      periodEnd: true,
      subtotal: true,
      discountTotal: true,
      taxTotal: true,
      total: true,
      amountPaid: true,
      creditedAmount: true,
      paidAt: true,
      notes: true,
      publicToken: true,
      branch: { select: { name: true, address: true, phone: true, email: true, timezone: true } },
      guardian: { select: { fullName: true, phone: true, email: true } },
      student: { select: { fullName: true, studentCode: true } },
      items: {
        orderBy: { sortOrder: "asc" },
        select: { description: true, quantity: true, unitPrice: true, discount: true, amount: true },
      },
      payments: {
        where: { status: "SUCCEEDED" },
        orderBy: { paidAt: "asc" },
        select: { amount: true, method: true, paidAt: true },
      },
    },
  });
}

export type InvoiceDocument = NonNullable<Awaited<ReturnType<typeof loadInvoiceDocument>>>;
