import "server-only";
import type { Db } from "@/lib/db/prisma";
import { assertCashAccount, nextDocumentNumber } from "@/lib/services/accounting/doc-helpers";
import { buildAging } from "@/lib/services/accounting/subledger-math";
import { addDaysToKey, dateFromKey, dateKeyInZone, dateKeyOfDateColumn } from "@/lib/utils/dates";
import { Errors } from "@/lib/utils/errors";
import { formatIDR, toRupiah } from "@/lib/utils/money";
import type { SchoolInvoiceInput, SchoolPaymentInput } from "@/lib/validations/schools";
import { contractMonths, instalmentPlan, monthlyCharge, schoolInvoiceStatus, taxOf } from "./school-math";

/**
 * B2B billing for school programmes. Invoices are generated per contract period —
 * one per month for per-student pricing, one per instalment for flat term fees — and are
 * idempotent on (contract, period key). The general ledger picks them up through the
 * ledger projector (ledger-sync.service), like parent invoices.
 */

const MONTHS_ID = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];
const monthLabel = (periodKey: string) => `${MONTHS_ID[Number(periodKey.slice(5, 7)) - 1]} ${periodKey.slice(0, 4)}`;

/** Pupils enrolled at any point of the period (withdrawn mid-month still count that month). */
async function rosterCount(tx: Db, batchId: string | null, periodStart: string, periodEnd: string) {
  if (!batchId) return 0;
  return tx.enrollment.count({
    where: {
      batchId,
      startDate: { lte: dateFromKey(periodEnd) },
      OR: [{ endDate: null }, { endDate: { gte: dateFromKey(periodStart) } }],
      status: { in: ["ACTIVE", "PAUSED", "COMPLETED", "WITHDRAWN"] },
    },
  });
}

/**
 * Issues every invoice that is due for the contract up to `today` and not yet issued.
 * Per-student contracts bill each month in advance on its first day (prorated for partial
 * months); flat contracts bill each instalment on its issue date.
 */
export async function generateContractInvoices(tx: Db, input: { contractId: string; today?: string; actorId: string | null }) {
  await tx.$queryRaw`select id from school_contracts where id = ${input.contractId}::uuid for update`;
  const c = await tx.schoolContract.findUnique({
    where: { id: input.contractId },
    select: {
      id: true,
      number: true,
      status: true,
      title: true,
      schoolId: true,
      branchId: true,
      startDate: true,
      endDate: true,
      endedAt: true,
      pricingModel: true,
      pricePerStudent: true,
      minBilledStudents: true,
      flatFee: true,
      installments: true,
      taxPercent: true,
      paymentTermDays: true,
      course: { select: { name: true } },
      branch: { select: { timezone: true } },
      batch: { select: { id: true } },
      invoices: { select: { periodKey: true } },
    },
  });
  if (!c) throw Errors.notFound("Contract");
  if (!["ACTIVE", "COMPLETED", "TERMINATED"].includes(c.status)) return { created: [] as string[] };

  const today = input.today ?? dateKeyInZone(new Date(), c.branch.timezone);
  const startKey = dateKeyOfDateColumn(c.startDate);
  let endKey = dateKeyOfDateColumn(c.endDate);
  if (c.endedAt && c.status === "TERMINATED") {
    const ended = dateKeyInZone(c.endedAt, c.branch.timezone);
    if (ended < endKey) endKey = ended;
  }
  const issued = new Set(c.invoices.map((i) => i.periodKey));
  const taxPercent = Number(c.taxPercent);
  const dueDate = addDaysToKey(today, c.paymentTermDays);
  const created: string[] = [];

  type Draft = { periodKey: string; periodStart: string; periodEnd: string; description: string; lines: { description: string; quantity: number; unitPrice: number; amount: number }[] };
  const drafts: Draft[] = [];

  if (c.pricingModel === "PER_STUDENT_MONTHLY") {
    const price = toRupiah(c.pricePerStudent);
    for (const m of contractMonths(startKey, endKey)) {
      if (m.periodStart > today || issued.has(m.periodKey)) continue;
      const active = await rosterCount(tx, c.batch?.id ?? null, m.periodStart, m.periodEnd);
      const { billedStudents, amount } = monthlyCharge({ activeStudents: active, minStudents: c.minBilledStudents, pricePerStudent: price, fraction: m.fraction });
      if (amount <= 0) continue;
      const partial = m.fraction < 1 ? ` (prorata ${m.daysCovered}/${m.daysInMonth} hari)` : "";
      const minNote = billedStudents > active ? ` — minimum ${c.minBilledStudents} siswa, terdaftar ${active}` : "";
      drafts.push({
        periodKey: m.periodKey,
        periodStart: m.periodStart,
        periodEnd: m.periodEnd,
        description: `${c.title} — ${monthLabel(m.periodKey)}`,
        lines: [
          {
            description: `Ekstrakurikuler ${c.course.name}, ${monthLabel(m.periodKey)}: ${billedStudents} siswa × ${formatIDR(price)}${partial}${minNote}`,
            quantity: billedStudents,
            unitPrice: price,
            amount,
          },
        ],
      });
    }
  } else {
    const plan = instalmentPlan({ startKey, endKey: dateKeyOfDateColumn(c.endDate), flatFee: toRupiah(c.flatFee), count: c.installments });
    for (const p of plan) {
      if (p.issueDate > today || issued.has(p.periodKey)) continue;
      // A terminated contract stops billing instalments that start after it ended.
      if (p.periodStart > endKey) continue;
      drafts.push({
        periodKey: p.periodKey,
        periodStart: p.periodStart,
        periodEnd: p.periodEnd,
        description: `${c.title} — angsuran ${p.number}/${plan.length}`,
        lines: [{ description: `Paket ekstrakurikuler ${c.course.name} (${c.number}), angsuran ${p.number} dari ${plan.length}`, quantity: 1, unitPrice: p.amount, amount: p.amount }],
      });
    }
  }

  for (const d of drafts) {
    const subtotal = d.lines.reduce((s, l) => s + l.amount, 0);
    const tax = taxOf(subtotal, taxPercent);
    const number = await nextDocumentNumber(tx, "SINV", c.branchId, today);
    await tx.schoolInvoice.create({
      data: {
        number,
        schoolId: c.schoolId,
        contractId: c.id,
        branchId: c.branchId,
        periodKey: d.periodKey,
        periodStart: dateFromKey(d.periodStart),
        periodEnd: dateFromKey(d.periodEnd),
        issueDate: dateFromKey(today),
        dueDate: dateFromKey(dueDate),
        description: d.description,
        subtotal,
        taxAmount: tax,
        total: subtotal + tax,
        createdById: input.actorId,
        lines: { create: d.lines.map((l, i) => ({ ...l, sortOrder: i })) },
      },
    });
    created.push(number);
  }
  return { created };
}

/** Contracts that may have invoices due (used by the cron and the "generate all" button). */
export async function billableContractIds(db: Db, opts: { branchIds?: string[] }) {
  const rows = await db.schoolContract.findMany({
    where: {
      ...(opts.branchIds ? { branchId: { in: opts.branchIds } } : {}),
      OR: [{ status: "ACTIVE" }, { status: { in: ["COMPLETED", "TERMINATED"] }, endedAt: { gte: new Date(Date.now() - 62 * 86_400_000) } }],
    },
    select: { id: true },
  });
  return rows.map((r) => r.id);
}

export async function createManualSchoolInvoice(tx: Db, input: SchoolInvoiceInput & { actorId: string }) {
  const school = await tx.school.findUnique({ where: { id: input.schoolId }, select: { branchId: true } });
  if (!school) throw Errors.notFound("School");
  if (input.contractId) {
    const c = await tx.schoolContract.findFirst({ where: { id: input.contractId, schoolId: input.schoolId }, select: { id: true } });
    if (!c) throw Errors.validation("That contract belongs to another school", { contractId: ["Mismatch"] });
  }
  const lines = input.lines.map((l, i) => ({ ...l, amount: l.quantity * l.unitPrice, sortOrder: i }));
  const subtotal = lines.reduce((s, l) => s + l.amount, 0);
  const tax = taxOf(subtotal, input.taxPercent);
  const number = await nextDocumentNumber(tx, "SINV", school.branchId, input.issueDate);
  return tx.schoolInvoice.create({
    data: {
      number,
      schoolId: input.schoolId,
      contractId: input.contractId ?? null,
      branchId: school.branchId,
      issueDate: dateFromKey(input.issueDate),
      dueDate: dateFromKey(input.dueDate),
      description: input.description,
      subtotal,
      taxAmount: tax,
      total: subtotal + tax,
      notes: input.notes ?? null,
      createdById: input.actorId,
      lines: { create: lines },
    },
    select: { id: true, number: true },
  });
}

export async function voidSchoolInvoice(tx: Db, input: { id: string; reason: string }) {
  await tx.$queryRaw`select id from school_invoices where id = ${input.id}::uuid for update`;
  const inv = await tx.schoolInvoice.findUnique({ where: { id: input.id }, select: { status: true, amountPaid: true } });
  if (!inv) throw Errors.notFound("Invoice");
  if (inv.status === "VOID") return;
  if (toRupiah(inv.amountPaid) > 0) throw Errors.conflict("This invoice has payments. Void the payments first.");
  // Freeing the period key lets the contract re-bill the period (e.g. with a corrected roster).
  await tx.schoolInvoice.update({ where: { id: input.id }, data: { status: "VOID", voidedAt: new Date(), voidReason: input.reason, periodKey: null } });
}

export async function recordSchoolPayment(tx: Db, input: SchoolPaymentInput & { actorId: string }) {
  await tx.$queryRaw`select id from school_invoices where id = ${input.invoiceId}::uuid for update`;
  const inv = await tx.schoolInvoice.findUnique({
    where: { id: input.invoiceId },
    select: { status: true, total: true, amountPaid: true, branchId: true, schoolId: true, number: true },
  });
  if (!inv) throw Errors.notFound("Invoice");
  if (inv.status === "VOID" || inv.status === "PAID") throw Errors.conflict(`This invoice is ${inv.status.toLowerCase()}.`);
  const outstanding = toRupiah(inv.total) - toRupiah(inv.amountPaid);
  const settled = input.amount + input.withholdingAmount;
  if (settled > outstanding) {
    throw Errors.validation(`More than the outstanding ${formatIDR(outstanding)}`, { amount: [`Max ${outstanding} including tax withheld`] });
  }
  if (input.amount > 0) await assertCashAccount(tx, input.depositAccountId, "depositAccountId");

  const number = await nextDocumentNumber(tx, "SRC", inv.branchId, input.paymentDate);
  const payment = await tx.schoolPayment.create({
    data: {
      number,
      schoolId: inv.schoolId,
      invoiceId: input.invoiceId,
      branchId: inv.branchId,
      paymentDate: dateFromKey(input.paymentDate),
      amount: input.amount,
      withholdingAmount: input.withholdingAmount,
      depositAccountId: input.depositAccountId,
      reference: input.reference ?? null,
      notes: input.notes ?? null,
      createdById: input.actorId,
    },
    select: { id: true, number: true },
  });
  const paid = toRupiah(inv.amountPaid) + settled;
  await tx.schoolInvoice.update({ where: { id: input.invoiceId }, data: { amountPaid: paid, status: schoolInvoiceStatus(toRupiah(inv.total), paid) } });
  return payment;
}

export async function voidSchoolPayment(tx: Db, input: { id: string; reason: string }) {
  await tx.$queryRaw`select id from school_payments where id = ${input.id}::uuid for update`;
  const p = await tx.schoolPayment.findUnique({ where: { id: input.id }, select: { status: true, invoiceId: true, amount: true, withholdingAmount: true } });
  if (!p) throw Errors.notFound("Payment");
  if (p.status === "VOID") return;
  await tx.$queryRaw`select id from school_invoices where id = ${p.invoiceId}::uuid for update`;
  const inv = await tx.schoolInvoice.findUniqueOrThrow({ where: { id: p.invoiceId }, select: { total: true, amountPaid: true, status: true } });
  const paid = Math.max(0, toRupiah(inv.amountPaid) - toRupiah(p.amount) - toRupiah(p.withholdingAmount));
  await tx.schoolPayment.update({ where: { id: input.id }, data: { status: "VOID", voidedAt: new Date(), voidReason: input.reason } });
  await tx.schoolInvoice.update({
    where: { id: p.invoiceId },
    data: { amountPaid: paid, status: inv.status === "VOID" ? "VOID" : schoolInvoiceStatus(toRupiah(inv.total), paid) },
  });
}

// ── Queries ─────────────────────────────────────────────────────────────────────

export async function listSchoolInvoices(db: Db, opts: { branchIds?: string[]; status?: string; from?: string; to?: string; schoolId?: string }) {
  return db.schoolInvoice.findMany({
    where: {
      ...(opts.branchIds ? { branchId: { in: opts.branchIds } } : {}),
      ...(opts.status === "UNPAID" ? { status: { in: ["OPEN", "PARTIALLY_PAID"] } } : opts.status ? { status: opts.status as "OPEN" } : {}),
      ...(opts.schoolId ? { schoolId: opts.schoolId } : {}),
      ...(opts.from || opts.to
        ? { issueDate: { ...(opts.from ? { gte: dateFromKey(opts.from) } : {}), ...(opts.to ? { lte: dateFromKey(opts.to) } : {}) } }
        : {}),
    },
    orderBy: [{ issueDate: "desc" }, { number: "desc" }],
    take: 500,
    select: {
      id: true,
      number: true,
      issueDate: true,
      dueDate: true,
      description: true,
      total: true,
      amountPaid: true,
      status: true,
      school: { select: { id: true, name: true } },
      contract: { select: { id: true, number: true } },
      branch: { select: { code: true } },
    },
  });
}

export async function getSchoolInvoice(db: Db, id: string) {
  return db.schoolInvoice.findUnique({
    where: { id },
    select: {
      id: true,
      number: true,
      status: true,
      branchId: true,
      periodKey: true,
      periodStart: true,
      periodEnd: true,
      issueDate: true,
      dueDate: true,
      description: true,
      subtotal: true,
      taxAmount: true,
      total: true,
      amountPaid: true,
      notes: true,
      voidReason: true,
      createdAt: true,
      school: {
        select: {
          id: true,
          name: true,
          address: true,
          city: true,
          npwp: true,
          contacts: { where: { OR: [{ isBilling: true }, { isPrimary: true }] }, orderBy: { isBilling: "desc" }, take: 1, select: { fullName: true, position: true, email: true, phone: true } },
        },
      },
      contract: { select: { id: true, number: true, title: true } },
      branch: { select: { name: true, address: true, phone: true, email: true, timezone: true } },
      lines: { orderBy: { sortOrder: "asc" }, select: { id: true, description: true, quantity: true, unitPrice: true, amount: true } },
      payments: {
        orderBy: { paymentDate: "asc" },
        select: {
          id: true,
          number: true,
          paymentDate: true,
          amount: true,
          withholdingAmount: true,
          reference: true,
          status: true,
          voidReason: true,
          depositAccount: { select: { code: true, name: true } },
        },
      },
      journalEntries: { orderBy: { createdAt: "asc" }, select: { id: true, number: true, sourceType: true, status: true } },
    },
  });
}

export async function schoolArAging(db: Db, opts: { branchIds?: string[]; today: string }) {
  const invoices = await db.schoolInvoice.findMany({
    where: { status: { in: ["OPEN", "PARTIALLY_PAID"] }, ...(opts.branchIds ? { branchId: { in: opts.branchIds } } : {}) },
    select: { id: true, number: true, dueDate: true, total: true, amountPaid: true, school: { select: { id: true, name: true } } },
  });
  return buildAging(
    invoices.map((i) => ({
      partyId: i.school.id,
      partyName: i.school.name,
      documentId: i.id,
      number: i.number,
      dueDate: dateKeyOfDateColumn(i.dueDate),
      outstanding: toRupiah(i.total) - toRupiah(i.amountPaid),
    })),
    opts.today,
  );
}

export async function listSchoolPayments(db: Db, opts: { branchIds?: string[]; from: string; to: string }) {
  return db.schoolPayment.findMany({
    where: { ...(opts.branchIds ? { branchId: { in: opts.branchIds } } : {}), paymentDate: { gte: dateFromKey(opts.from), lte: dateFromKey(opts.to) } },
    orderBy: [{ paymentDate: "desc" }, { number: "desc" }],
    take: 300,
    select: {
      id: true,
      number: true,
      paymentDate: true,
      amount: true,
      withholdingAmount: true,
      reference: true,
      status: true,
      voidReason: true,
      school: { select: { id: true, name: true } },
      invoice: { select: { id: true, number: true } },
      depositAccount: { select: { name: true } },
    },
  });
}
