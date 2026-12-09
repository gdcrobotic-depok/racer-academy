import "server-only";
import { after } from "next/server";
import { prisma, type Db } from "@/lib/db/prisma";
import { Prisma } from "@/lib/generated/prisma/client";
import { addDaysToKey, dateKeyInZone, dateKeyOfDateColumn, DEFAULT_TIMEZONE } from "@/lib/utils/dates";
import { toRupiah } from "@/lib/utils/money";
import { postJournal, reverseJournal } from "./journal.service";
import {
  earnedToDate,
  expenseAccrualPosting,
  expensePaymentPosting,
  invoicePosting,
  paymentPosting,
  recognitionPosting,
  refundPosting,
  schoolInvoicePosting,
  schoolPaymentPosting,
  type InvoiceItemKind,
} from "./posting-rules";

/**
 * The general ledger is a projection of billing and expense documents.
 * Every function here is idempotent (partial unique indexes in 05_accounting.sql) and
 * posts one document per transaction on the service connection, so:
 *  - the first run after deployment backfills all historical billing,
 *  - cron, after-commit hooks and the "Post now" button can overlap safely,
 *  - one bad document never blocks the rest.
 */

type Outcome = "posted" | "skipped";

const isDuplicate = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";

async function once(fn: (tx: Db) => Promise<boolean>): Promise<Outcome> {
  try {
    return (await prisma.$transaction((tx) => fn(tx), { timeout: 20_000 })) ? "posted" : "skipped";
  } catch (error) {
    if (isDuplicate(error)) return "skipped"; // another worker posted it first
    throw error;
  }
}

// ── Invoices ────────────────────────────────────────────────────────────────────

export function postInvoice(invoiceId: string) {
  return once(async (tx) => {
    const inv = await tx.invoice.findUnique({
      where: { id: invoiceId },
      select: {
        number: true,
        status: true,
        branchId: true,
        issueDate: true,
        taxTotal: true,
        periodStart: true,
        periodEnd: true,
        subscription: { select: { plan: { select: { cycle: true } } } },
        items: {
          select: {
            type: true,
            quantity: true,
            unitPrice: true,
            discount: true,
            amount: true,
            revenueAccountId: true,
            kit: { select: { purchaseCost: true, kitType: { select: { unitCost: true } } } },
          },
        },
        journalEntries: { where: { sourceType: "INVOICE" }, select: { id: true } },
      },
    });
    // A voided invoice that was never posted needs nothing (net zero).
    if (!inv || inv.status === "DRAFT" || inv.status === "VOID" || inv.journalEntries.length > 0) return false;

    const cycle = inv.subscription?.plan.cycle;
    const tuitionMode = cycle === "MONTHLY" ? "MONTHLY" : cycle === "TERM" && inv.periodStart && inv.periodEnd ? "TERM" : "OTHER";

    await postJournal(tx, {
      branchId: inv.branchId,
      entryDate: dateKeyOfDateColumn(inv.issueDate),
      description: `Invoice ${inv.number}`,
      sourceType: "INVOICE",
      lines: invoicePosting({
        tuitionMode,
        taxTotal: toRupiah(inv.taxTotal),
        items: inv.items.map((i) => ({
          type: i.type as InvoiceItemKind,
          gross: Math.round(Number(i.quantity) * toRupiah(i.unitPrice)),
          discount: toRupiah(i.discount),
          amount: toRupiah(i.amount),
          revenueAccountId: i.revenueAccountId,
          cost: i.type === "KIT_SALE" && i.kit ? toRupiah(i.kit.purchaseCost ?? i.kit.kitType.unitCost) : 0,
        })),
      }),
      invoiceId,
      createdById: null,
      mode: "system",
    });
    return true;
  });
}

/**
 * Voided after it was posted → reverse the invoice, any revenue already recognised and any
 * revenue reclassification (ADJUSTMENT linked to the invoice), so the void nets every account to zero.
 */
export function postInvoiceVoid(invoiceId: string) {
  return once(async (tx) => {
    const inv = await tx.invoice.findUnique({
      where: { id: invoiceId },
      select: {
        status: true,
        voidedAt: true,
        voidReason: true,
        updatedAt: true,
        branch: { select: { timezone: true } },
        journalEntries: {
          where: { status: "POSTED", sourceType: { in: ["INVOICE", "REVENUE_RECOGNITION", "ADJUSTMENT"] } },
          select: { id: true },
        },
      },
    });
    if (!inv || inv.status !== "VOID" || inv.journalEntries.length === 0) return false;

    const on = dateKeyInZone(inv.voidedAt ?? inv.updatedAt, inv.branch.timezone);
    for (const e of inv.journalEntries) {
      await reverseJournal(tx, { entryId: e.id, reverseOn: on, reason: inv.voidReason ?? "Invoice voided", actorId: null, mode: "system" });
    }
    return true;
  });
}

// ── Payments ────────────────────────────────────────────────────────────────────

function loadPayment(tx: Db, paymentId: string) {
  return tx.payment.findUnique({
    where: { id: paymentId },
    select: {
      status: true,
      provider: true,
      method: true,
      amount: true,
      overpaidAmount: true,
      feeAmount: true,
      paidAt: true,
      updatedAt: true,
      branchId: true,
      orderId: true,
      branch: { select: { timezone: true } },
      invoice: { select: { number: true } },
      journalEntries: { select: { sourceType: true } },
    },
  });
}

export function postPaymentReceipt(paymentId: string) {
  return once(async (tx) => {
    const p = await loadPayment(tx, paymentId);
    if (!p || !p.paidAt || (p.status !== "SUCCEEDED" && p.status !== "REFUNDED")) return false;
    if (p.journalEntries.some((e) => e.sourceType === "PAYMENT")) return false;

    await postJournal(tx, {
      branchId: p.branchId,
      entryDate: dateKeyInZone(p.paidAt, p.branch.timezone),
      description: `Payment for ${p.invoice.number} (${p.provider.toLowerCase()} ${p.method.toLowerCase()})`,
      sourceType: "PAYMENT",
      lines: paymentPosting({
        provider: p.provider,
        method: p.method,
        amount: toRupiah(p.amount),
        overpaid: toRupiah(p.overpaidAmount),
        fee: toRupiah(p.feeAmount),
      }),
      paymentId,
      createdById: null,
      mode: "system",
    });
    return true;
  });
}

export function postRefund(paymentId: string) {
  return once(async (tx) => {
    const p = await loadPayment(tx, paymentId);
    if (!p || p.status !== "REFUNDED") return false;
    if (!p.journalEntries.some((e) => e.sourceType === "PAYMENT")) return false; // receipt must exist first
    if (p.journalEntries.some((e) => e.sourceType === "REFUND")) return false;

    await postJournal(tx, {
      branchId: p.branchId,
      entryDate: dateKeyInZone(p.updatedAt, p.branch.timezone),
      description: `Refund of ${p.orderId} (${p.invoice.number})`,
      sourceType: "REFUND",
      lines: refundPosting({
        provider: p.provider,
        method: p.method,
        amount: toRupiah(p.amount),
        overpaid: toRupiah(p.overpaidAmount),
      }),
      paymentId,
      createdById: null,
      mode: "system",
    });
    return true;
  });
}

// ── Expenses ────────────────────────────────────────────────────────────────────

export function postExpense(expenseId: string) {
  return once(async (tx) => {
    const e = await tx.expense.findUnique({
      where: { id: expenseId },
      select: {
        status: true,
        branchId: true,
        expenseDate: true,
        paidAt: true,
        amount: true,
        taxAmount: true,
        description: true,
        vendorName: true,
        categoryAccountId: true,
        paymentAccountId: true,
        approvedById: true,
        branch: { select: { timezone: true } },
        journalEntries: { select: { id: true, sourceType: true, status: true } },
      },
    });
    if (!e || e.status === "DRAFT") return false;

    const label = `${e.vendorName ? `${e.vendorName}: ` : ""}${e.description}`;
    const posted = (type: "EXPENSE" | "PAYMENT") => e.journalEntries.some((j) => j.sourceType === type);
    let changed = false;

    if (e.status === "VOID") {
      for (const j of e.journalEntries.filter((j) => j.status === "POSTED" && j.sourceType !== "REVERSAL")) {
        await reverseJournal(tx, {
          entryId: j.id,
          reverseOn: dateKeyInZone(new Date(), e.branch.timezone),
          reason: "Expense voided",
          actorId: e.approvedById,
          mode: "system",
        });
        changed = true;
      }
      return changed;
    }

    const amount = toRupiah(e.amount);
    const tax = toRupiah(e.taxAmount);
    if (!posted("EXPENSE")) {
      await postJournal(tx, {
        branchId: e.branchId,
        entryDate: dateKeyOfDateColumn(e.expenseDate),
        description: `Expense — ${label}`,
        sourceType: "EXPENSE",
        lines: expenseAccrualPosting({ categoryAccountId: e.categoryAccountId, amount, tax }),
        expenseId,
        createdById: e.approvedById,
        mode: "system",
      });
      changed = true;
    }
    if (e.status === "PAID" && e.paymentAccountId && e.paidAt && !posted("PAYMENT")) {
      await postJournal(tx, {
        branchId: e.branchId,
        entryDate: dateKeyInZone(e.paidAt, e.branch.timezone),
        description: `Expense paid — ${label}`,
        sourceType: "PAYMENT",
        lines: expensePaymentPosting({ paymentAccountId: e.paymentAccountId, total: amount + tax }),
        expenseId,
        createdById: e.approvedById,
        mode: "system",
      });
      changed = true;
    }
    return changed;
  });
}

// ── Schools (B2B) ───────────────────────────────────────────────────────────────

/** Posts a school invoice, or reverses it once voided. */
export function postSchoolInvoice(id: string) {
  return once(async (tx) => {
    const inv = await tx.schoolInvoice.findUnique({
      where: { id },
      select: {
        number: true,
        status: true,
        branchId: true,
        issueDate: true,
        subtotal: true,
        taxAmount: true,
        voidedAt: true,
        voidReason: true,
        school: { select: { name: true } },
        branch: { select: { timezone: true } },
        journalEntries: { where: { sourceType: "SCHOOL_INVOICE" }, select: { id: true, status: true } },
      },
    });
    if (!inv) return false;
    const posted = inv.journalEntries[0];
    if (inv.status === "VOID") {
      if (!posted || posted.status !== "POSTED") return false;
      await reverseJournal(tx, {
        entryId: posted.id,
        reverseOn: dateKeyInZone(inv.voidedAt ?? new Date(), inv.branch.timezone),
        reason: inv.voidReason ?? "School invoice voided",
        actorId: null,
        mode: "system",
      });
      return true;
    }
    if (posted) return false;
    await postJournal(tx, {
      branchId: inv.branchId,
      entryDate: dateKeyOfDateColumn(inv.issueDate),
      description: `School invoice ${inv.number} — ${inv.school.name}`,
      sourceType: "SCHOOL_INVOICE",
      lines: schoolInvoicePosting({ subtotal: toRupiah(inv.subtotal), tax: toRupiah(inv.taxAmount) }),
      schoolInvoiceId: id,
      createdById: null,
      mode: "system",
    });
    return true;
  });
}

/** Posts a school payment, or reverses it once voided. */
export function postSchoolPayment(id: string) {
  return once(async (tx) => {
    const p = await tx.schoolPayment.findUnique({
      where: { id },
      select: {
        number: true,
        status: true,
        branchId: true,
        paymentDate: true,
        amount: true,
        withholdingAmount: true,
        depositAccountId: true,
        voidedAt: true,
        voidReason: true,
        school: { select: { name: true } },
        invoice: { select: { number: true } },
        branch: { select: { timezone: true } },
        journalEntries: { where: { sourceType: "SCHOOL_PAYMENT" }, select: { id: true, status: true } },
      },
    });
    if (!p) return false;
    const posted = p.journalEntries[0];
    if (p.status === "VOID") {
      if (!posted || posted.status !== "POSTED") return false;
      await reverseJournal(tx, {
        entryId: posted.id,
        reverseOn: dateKeyInZone(p.voidedAt ?? new Date(), p.branch.timezone),
        reason: p.voidReason ?? "School payment voided",
        actorId: null,
        mode: "system",
      });
      return true;
    }
    if (posted) return false;
    await postJournal(tx, {
      branchId: p.branchId,
      entryDate: dateKeyOfDateColumn(p.paymentDate),
      description: `Payment ${p.number} from ${p.school.name} for ${p.invoice.number}`,
      sourceType: "SCHOOL_PAYMENT",
      lines: schoolPaymentPosting({ depositAccountId: p.depositAccountId, amount: toRupiah(p.amount), withholding: toRupiah(p.withholdingAmount) }),
      schoolPaymentId: id,
      createdById: null,
      mode: "system",
    });
    return true;
  });
}

// ── Deferred revenue ────────────────────────────────────────────────────────────

/**
 * Recognises term-package tuition straight-line through the end of the last completed
 * month (the monthly close). Posts only the difference to what is already recognised,
 * so it can run any number of times.
 */
export async function recognizeDeferredRevenue(asOf?: string) {
  const today = dateKeyInZone(new Date(), DEFAULT_TIMEZONE);
  const through = asOf ?? addDaysToKey(`${today.slice(0, 7)}-01`, -1);

  const lines = await prisma.journalLine.findMany({
    where: {
      account: { systemKey: "DEFERRED_TUITION" },
      journalEntry: { invoiceId: { not: null }, status: { in: ["POSTED", "REVERSED"] } },
    },
    select: {
      debit: true,
      credit: true,
      journalEntry: { select: { invoiceId: true, sourceType: true, reversalOf: { select: { sourceType: true } } } },
    },
  });

  // deferred = net credited by the invoice (and its reversal); recognised = net released.
  const perInvoice = new Map<string, { deferred: number; recognised: number }>();
  for (const l of lines) {
    const invoiceId = l.journalEntry.invoiceId!;
    const source = l.journalEntry.sourceType === "REVERSAL" ? l.journalEntry.reversalOf?.sourceType : l.journalEntry.sourceType;
    const acc = perInvoice.get(invoiceId) ?? { deferred: 0, recognised: 0 };
    const creditMinusDebit = toRupiah(l.credit) - toRupiah(l.debit);
    if (source === "INVOICE") acc.deferred += creditMinusDebit;
    else if (source === "REVENUE_RECOGNITION") acc.recognised -= creditMinusDebit;
    perInvoice.set(invoiceId, acc);
  }

  const open = [...perInvoice.entries()].filter(([, v]) => v.deferred !== v.recognised);
  if (open.length === 0) return { posted: 0 };

  const invoices = await prisma.invoice.findMany({
    where: { id: { in: open.map(([id]) => id) } },
    select: { id: true, number: true, branchId: true, periodStart: true, periodEnd: true },
  });

  let posted = 0;
  for (const inv of invoices) {
    if (!inv.periodStart || !inv.periodEnd) continue;
    const { deferred, recognised } = perInvoice.get(inv.id)!;
    const target = earnedToDate(deferred, dateKeyOfDateColumn(inv.periodStart), dateKeyOfDateColumn(inv.periodEnd), through);
    const delta = target - recognised;
    if (delta === 0) continue;

    const outcome = await once(async (tx) => {
      await postJournal(tx, {
        branchId: inv.branchId,
        entryDate: through,
        description: `Revenue recognised for ${inv.number} through ${through}`,
        sourceType: "REVENUE_RECOGNITION",
        lines: recognitionPosting(delta),
        invoiceId: inv.id,
        createdById: null,
        mode: "system",
      });
      return true;
    });
    if (outcome === "posted") posted += 1;
  }
  return { posted };
}

// ── Orchestration ───────────────────────────────────────────────────────────────

const PENDING = {
  invoices: { status: { notIn: ["DRAFT", "VOID"] }, journalEntries: { none: { sourceType: "INVOICE" } } },
  payments: { status: { in: ["SUCCEEDED", "REFUNDED"] }, paidAt: { not: null }, journalEntries: { none: { sourceType: "PAYMENT" } } },
  refunds: { status: "REFUNDED", journalEntries: { none: { sourceType: "REFUND" } } },
  voids: { status: "VOID", journalEntries: { some: { status: "POSTED", sourceType: { in: ["INVOICE", "REVENUE_RECOGNITION"] } } } },
  expenses: {
    OR: [
      { status: { in: ["APPROVED", "PAID"] }, journalEntries: { none: { sourceType: "EXPENSE" } } },
      { status: "PAID", journalEntries: { none: { sourceType: "PAYMENT" } } },
      { status: "VOID", journalEntries: { some: { status: "POSTED", sourceType: { in: ["EXPENSE", "PAYMENT"] } } } },
    ],
  },
  schoolInvoices: {
    OR: [
      { status: { not: "VOID" }, journalEntries: { none: { sourceType: "SCHOOL_INVOICE" } } },
      { status: "VOID", journalEntries: { some: { status: "POSTED", sourceType: "SCHOOL_INVOICE" } } },
    ],
  },
  schoolPayments: {
    OR: [
      { status: "POSTED", journalEntries: { none: { sourceType: "SCHOOL_PAYMENT" } } },
      { status: "VOID", journalEntries: { some: { status: "POSTED", sourceType: "SCHOOL_PAYMENT" } } },
    ],
  },
} satisfies {
  invoices: Prisma.InvoiceWhereInput;
  payments: Prisma.PaymentWhereInput;
  refunds: Prisma.PaymentWhereInput;
  voids: Prisma.InvoiceWhereInput;
  expenses: Prisma.ExpenseWhereInput;
  schoolInvoices: Prisma.SchoolInvoiceWhereInput;
  schoolPayments: Prisma.SchoolPaymentWhereInput;
};

export async function countUnposted() {
  const [invoices, payments, refunds, voids, expenses, schoolInvoices, schoolPayments] = await Promise.all([
    prisma.invoice.count({ where: PENDING.invoices }),
    prisma.payment.count({ where: PENDING.payments }),
    prisma.payment.count({ where: PENDING.refunds }),
    prisma.invoice.count({ where: PENDING.voids }),
    prisma.expense.count({ where: PENDING.expenses }),
    prisma.schoolInvoice.count({ where: PENDING.schoolInvoices }),
    prisma.schoolPayment.count({ where: PENDING.schoolPayments }),
  ]);
  const schools = schoolInvoices + schoolPayments;
  return { invoices, payments, refunds, voids, expenses, schools, total: invoices + payments + refunds + voids + expenses + schools };
}

/** Posts everything that is missing, oldest first. Returns counts and failed document ids. */
export async function postPendingLedger(opts: { limit?: number; recognise?: boolean } = {}) {
  const take = opts.limit ?? 500;
  const summary = { invoices: 0, payments: 0, refunds: 0, voids: 0, expenses: 0, schools: 0, recognised: 0, failed: [] as string[] };
  type Key = "invoices" | "payments" | "refunds" | "voids" | "expenses" | "schools";

  const run = async (ids: { id: string }[], fn: (id: string) => Promise<Outcome>, key: Key) => {
    for (const { id } of ids) {
      try {
        if ((await fn(id)) === "posted") summary[key] += 1;
      } catch (error) {
        console.error(`[ledger] ${key} ${id} failed`, error);
        summary.failed.push(`${key}:${id}`);
      }
    }
  };

  // Invoices before their payments keeps the ledger readable; balances don't depend on it.
  await run(await prisma.invoice.findMany({ where: PENDING.invoices, orderBy: { issueDate: "asc" }, take, select: { id: true } }), postInvoice, "invoices");
  await run(await prisma.payment.findMany({ where: PENDING.payments, orderBy: { paidAt: "asc" }, take, select: { id: true } }), postPaymentReceipt, "payments");
  await run(await prisma.payment.findMany({ where: PENDING.refunds, take, select: { id: true } }), postRefund, "refunds");
  await run(await prisma.invoice.findMany({ where: PENDING.voids, take, select: { id: true } }), postInvoiceVoid, "voids");
  await run(await prisma.expense.findMany({ where: PENDING.expenses, orderBy: { expenseDate: "asc" }, take, select: { id: true } }), postExpense, "expenses");
  await run(await prisma.schoolInvoice.findMany({ where: PENDING.schoolInvoices, orderBy: { issueDate: "asc" }, take, select: { id: true } }), postSchoolInvoice, "schools");
  await run(await prisma.schoolPayment.findMany({ where: PENDING.schoolPayments, orderBy: { paymentDate: "asc" }, take, select: { id: true } }), postSchoolPayment, "schools");

  if (opts.recognise !== false) {
    try {
      summary.recognised = (await recognizeDeferredRevenue()).posted;
    } catch (error) {
      console.error("[ledger] revenue recognition failed", error);
      summary.failed.push("recognition");
    }
  }
  return summary;
}

/** Fire-and-forget after the response (billing actions, webhooks). The cron is the guarantee. */
export function scheduleLedgerSync() {
  after(async () => {
    try {
      await postPendingLedger({ limit: 50, recognise: false });
    } catch (error) {
      console.error("[ledger] background sync failed", error);
    }
  });
}
