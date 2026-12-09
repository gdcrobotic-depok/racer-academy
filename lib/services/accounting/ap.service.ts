import "server-only";
import type { Db } from "@/lib/db/prisma";
import { addDaysToKey, dateFromKey, dateKeyOfDateColumn } from "@/lib/utils/dates";
import { Errors } from "@/lib/utils/errors";
import { toRupiah } from "@/lib/utils/money";
import type { BillInput, BillPaymentInput, VendorInput } from "@/lib/validations/finance-ops";
import { assertBillLineAccounts, assertCashAccount, nextDocumentNumber } from "./doc-helpers";
import { postJournal, reverseJournal } from "./journal.service";
import { billPaymentPosting, billPosting } from "./posting-rules";
import { allocationErrors, buildAging, settlementStatus, withRunningBalance } from "./subledger-math";

/**
 * Accounts payable. Every document posts to the GL inside the caller's transaction,
 * so a bill and its journal entry always exist together (or not at all).
 *   bill approved → Dr lines + PPN masukan / Cr A/P
 *   payment       → Dr A/P / Cr cash or bank (allocated to one or more bills)
 *   void          → reversal entries; bills only while nothing is paid
 */

// ── Vendors ─────────────────────────────────────────────────────────────────────

export async function listVendors(db: Db, opts: { includeInactive?: boolean; branchIds?: string[] } = {}) {
  const [vendors, open] = await Promise.all([
    db.vendor.findMany({
      where: opts.includeInactive ? {} : { isActive: true },
      orderBy: { name: "asc" },
      select: {
        id: true,
        code: true,
        name: true,
        taxId: true,
        email: true,
        phone: true,
        address: true,
        bankName: true,
        bankAccountNo: true,
        bankAccountName: true,
        paymentTermDays: true,
        defaultAccountId: true,
        isActive: true,
        defaultAccount: { select: { code: true, name: true } },
      },
    }),
    db.bill.groupBy({
      by: ["vendorId"],
      where: { status: { in: ["OPEN", "PARTIALLY_PAID"] }, ...(opts.branchIds ? { branchId: { in: opts.branchIds } } : {}) },
      _sum: { total: true, amountPaid: true },
    }),
  ]);
  const balance = new Map(open.map((g) => [g.vendorId, toRupiah(g._sum.total) - toRupiah(g._sum.amountPaid)]));
  return vendors.map((v) => ({ ...v, openBalance: balance.get(v.id) ?? 0 }));
}

export async function saveVendor(tx: Db, input: VendorInput) {
  const data = {
    code: input.code,
    name: input.name,
    taxId: input.taxId ?? null,
    email: input.email ?? null,
    phone: input.phone ?? null,
    address: input.address ?? null,
    bankName: input.bankName ?? null,
    bankAccountNo: input.bankAccountNo ?? null,
    bankAccountName: input.bankAccountName ?? null,
    paymentTermDays: input.paymentTermDays,
    defaultAccountId: input.defaultAccountId ?? null,
    isActive: input.isActive,
  };
  if (input.defaultAccountId) await assertBillLineAccounts(tx, [input.defaultAccountId]);
  const clash = await tx.vendor.findUnique({ where: { code: input.code }, select: { id: true } });
  if (clash && clash.id !== input.vendorId) throw Errors.validation("Code already used", { code: ["Another vendor uses this code"] });

  return input.vendorId
    ? tx.vendor.update({ where: { id: input.vendorId }, data, select: { id: true } })
    : tx.vendor.create({ data, select: { id: true } });
}

// ── Bills ───────────────────────────────────────────────────────────────────────

export async function createBill(tx: Db, input: BillInput & { actorId: string }) {
  const vendor = await tx.vendor.findUnique({ where: { id: input.vendorId }, select: { isActive: true } });
  if (!vendor?.isActive) throw Errors.validation("Choose an active vendor", { vendorId: ["Inactive or missing"] });
  await assertBillLineAccounts(
    tx,
    input.lines.map((l) => l.accountId),
  );

  const subtotal = input.lines.reduce((s, l) => s + l.amount, 0);
  const number = await nextDocumentNumber(tx, "BILL", input.branchId, input.billDate);
  const bill = await tx.bill.create({
    data: {
      number,
      branchId: input.branchId,
      vendorId: input.vendorId,
      vendorInvoiceNo: input.vendorInvoiceNo ?? null,
      billDate: dateFromKey(input.billDate),
      dueDate: dateFromKey(input.dueDate),
      subtotal,
      taxTotal: input.taxAmount,
      total: subtotal + input.taxAmount,
      notes: input.notes ?? null,
      createdById: input.actorId,
      lines: { create: input.lines.map((l, i) => ({ lineNo: i + 1, accountId: l.accountId, description: l.description, amount: l.amount })) },
    },
    select: { id: true, number: true },
  });
  if (input.approve) await approveBill(tx, { billId: bill.id, actorId: input.actorId });
  return bill;
}

async function lockBill(tx: Db, billId: string) {
  await tx.$queryRaw`select id from bills where id = ${billId}::uuid for update`;
  const bill = await tx.bill.findUnique({
    where: { id: billId },
    select: {
      id: true,
      number: true,
      status: true,
      branchId: true,
      billDate: true,
      taxTotal: true,
      total: true,
      amountPaid: true,
      vendor: { select: { name: true } },
      lines: { orderBy: { lineNo: "asc" }, select: { accountId: true, description: true, amount: true } },
      journalEntries: { where: { sourceType: "BILL", status: "POSTED" }, select: { id: true } },
    },
  });
  if (!bill) throw Errors.notFound("Bill");
  return bill;
}

export async function approveBill(tx: Db, input: { billId: string; actorId: string }) {
  const bill = await lockBill(tx, input.billId);
  if (bill.status !== "DRAFT") throw Errors.conflict("Only draft bills can be approved.");
  await assertBillLineAccounts(
    tx,
    bill.lines.map((l) => l.accountId),
  );

  const entry = await postJournal(tx, {
    branchId: bill.branchId,
    entryDate: dateKeyOfDateColumn(bill.billDate),
    description: `Bill ${bill.number} — ${bill.vendor.name}`,
    sourceType: "BILL",
    lines: billPosting({
      lines: bill.lines.map((l) => ({ accountId: l.accountId, amount: toRupiah(l.amount), memo: l.description })),
      tax: toRupiah(bill.taxTotal),
    }),
    billId: bill.id,
    createdById: input.actorId,
    mode: "manual",
  });
  await tx.bill.update({
    where: { id: bill.id },
    data: { status: "OPEN", approvedById: input.actorId, approvedAt: new Date() },
  });
  return entry;
}

export async function deleteDraftBill(tx: Db, billId: string) {
  const bill = await lockBill(tx, billId);
  if (bill.status !== "DRAFT") throw Errors.conflict("Only drafts can be deleted; void an approved bill instead.");
  await tx.bill.delete({ where: { id: billId } });
}

export async function voidBill(tx: Db, input: { billId: string; reason: string; voidOn: string; actorId: string }) {
  const bill = await lockBill(tx, input.billId);
  if (bill.status === "VOID") return;
  if (toRupiah(bill.amountPaid) > 0) throw Errors.conflict("This bill has payments. Void the payments first.");
  for (const e of bill.journalEntries) {
    await reverseJournal(tx, { entryId: e.id, reverseOn: input.voidOn, reason: `Bill voided: ${input.reason}`, actorId: input.actorId, mode: "manual" });
  }
  await tx.bill.update({ where: { id: bill.id }, data: { status: "VOID", voidedAt: new Date(), voidReason: input.reason } });
}

// ── Payments ────────────────────────────────────────────────────────────────────

/** Locks and returns the vendor's open bills in a branch (oldest due first). */
async function lockOpenBills(tx: Db, vendorId: string, branchId: string) {
  await tx.$queryRaw`
    select id from bills
     where vendor_id = ${vendorId}::uuid and branch_id = ${branchId}::uuid
       and status in ('OPEN', 'PARTIALLY_PAID')
     order by id
       for update`;
  const bills = await tx.bill.findMany({
    where: { vendorId, branchId, status: { in: ["OPEN", "PARTIALLY_PAID"] } },
    orderBy: [{ dueDate: "asc" }, { number: "asc" }],
    select: { id: true, number: true, dueDate: true, total: true, amountPaid: true },
  });
  return bills.map((b) => ({ ...b, outstanding: toRupiah(b.total) - toRupiah(b.amountPaid) }));
}

export async function recordBillPayment(tx: Db, input: BillPaymentInput & { actorId: string }) {
  const account = await assertCashAccount(tx, input.paymentAccountId, "paymentAccountId");
  const open = await lockOpenBills(tx, input.vendorId, input.branchId);
  const allocations = input.allocations.map((a) => ({ id: a.billId, amount: a.amount }));
  const problems = allocationErrors(
    input.amount,
    allocations,
    open.map((b) => ({ id: b.id, dueDate: dateKeyOfDateColumn(b.dueDate), outstanding: b.outstanding })),
  );
  if (problems.length) throw Errors.validation(problems[0]!, { allocations: problems });

  const vendor = await tx.vendor.findUniqueOrThrow({ where: { id: input.vendorId }, select: { name: true } });
  const number = await nextDocumentNumber(tx, "BPAY", input.branchId, input.paymentDate);
  const payment = await tx.billPayment.create({
    data: {
      number,
      branchId: input.branchId,
      vendorId: input.vendorId,
      paymentDate: dateFromKey(input.paymentDate),
      paymentAccountId: account.id,
      amount: input.amount,
      reference: input.reference ?? null,
      notes: input.notes ?? null,
      createdById: input.actorId,
      allocations: { create: input.allocations.map((a) => ({ billId: a.billId, amount: a.amount })) },
    },
    select: { id: true, number: true },
  });

  for (const a of input.allocations) {
    const bill = open.find((b) => b.id === a.billId)!;
    const paid = toRupiah(bill.amountPaid) + a.amount;
    await tx.bill.update({ where: { id: bill.id }, data: { amountPaid: paid, status: settlementStatus(toRupiah(bill.total), paid) } });
  }

  const numbers = input.allocations.map((a) => open.find((b) => b.id === a.billId)!.number).join(", ");
  await postJournal(tx, {
    branchId: input.branchId,
    entryDate: input.paymentDate,
    description: `Payment ${number} to ${vendor.name} (${numbers})`,
    sourceType: "BILL_PAYMENT",
    lines: billPaymentPosting({ paymentAccountId: account.id, amount: input.amount }),
    billPaymentId: payment.id,
    createdById: input.actorId,
    mode: "manual",
  });
  return payment;
}

export async function voidBillPayment(tx: Db, input: { id: string; reason: string; voidOn: string; actorId: string }) {
  await tx.$queryRaw`select id from bill_payments where id = ${input.id}::uuid for update`;
  const p = await tx.billPayment.findUnique({
    where: { id: input.id },
    select: {
      status: true,
      allocations: { select: { billId: true, amount: true } },
      journalEntries: { where: { sourceType: "BILL_PAYMENT", status: "POSTED" }, select: { id: true } },
    },
  });
  if (!p) throw Errors.notFound("Payment");
  if (p.status === "VOID") return;

  for (const a of p.allocations) {
    await tx.$queryRaw`select id from bills where id = ${a.billId}::uuid for update`;
    const bill = await tx.bill.findUniqueOrThrow({ where: { id: a.billId }, select: { total: true, amountPaid: true, status: true } });
    const paid = Math.max(0, toRupiah(bill.amountPaid) - toRupiah(a.amount));
    await tx.bill.update({
      where: { id: a.billId },
      data: { amountPaid: paid, status: bill.status === "VOID" ? "VOID" : settlementStatus(toRupiah(bill.total), paid) },
    });
  }
  for (const e of p.journalEntries) {
    await reverseJournal(tx, { entryId: e.id, reverseOn: input.voidOn, reason: `Payment voided: ${input.reason}`, actorId: input.actorId, mode: "manual" });
  }
  await tx.billPayment.update({ where: { id: input.id }, data: { status: "VOID", voidedAt: new Date(), voidReason: input.reason } });
}

// ── Queries ─────────────────────────────────────────────────────────────────────

export async function listBills(db: Db, opts: { branchIds?: string[]; status?: string; vendorId?: string; from?: string; to?: string }) {
  return db.bill.findMany({
    where: {
      ...(opts.branchIds ? { branchId: { in: opts.branchIds } } : {}),
      ...(opts.status === "UNPAID" ? { status: { in: ["OPEN", "PARTIALLY_PAID"] } } : opts.status ? { status: opts.status as "OPEN" } : {}),
      ...(opts.vendorId ? { vendorId: opts.vendorId } : {}),
      ...(opts.from && opts.to ? { billDate: { gte: dateFromKey(opts.from), lte: dateFromKey(opts.to) } } : {}),
    },
    orderBy: [{ billDate: "desc" }, { number: "desc" }],
    take: 300,
    select: {
      id: true,
      number: true,
      vendorInvoiceNo: true,
      billDate: true,
      dueDate: true,
      status: true,
      total: true,
      amountPaid: true,
      branch: { select: { code: true } },
      vendor: { select: { id: true, name: true } },
    },
  });
}

export async function getBill(db: Db, billId: string) {
  return db.bill.findUnique({
    where: { id: billId },
    select: {
      id: true,
      number: true,
      branchId: true,
      vendorInvoiceNo: true,
      billDate: true,
      dueDate: true,
      status: true,
      subtotal: true,
      taxTotal: true,
      total: true,
      amountPaid: true,
      notes: true,
      approvedAt: true,
      voidedAt: true,
      voidReason: true,
      branch: { select: { name: true } },
      vendor: { select: { id: true, code: true, name: true } },
      createdBy: { select: { fullName: true } },
      approvedBy: { select: { fullName: true } },
      lines: { orderBy: { lineNo: "asc" }, select: { id: true, description: true, amount: true, account: { select: { code: true, name: true } } } },
      allocations: {
        select: {
          amount: true,
          billPayment: { select: { id: true, number: true, paymentDate: true, status: true, paymentAccount: { select: { name: true } } } },
        },
      },
      journalEntries: { orderBy: { createdAt: "asc" }, select: { id: true, number: true, sourceType: true, status: true } },
    },
  });
}

export async function openBillsByVendor(db: Db, opts: { branchIds?: string[] }) {
  const bills = await db.bill.findMany({
    where: { status: { in: ["OPEN", "PARTIALLY_PAID"] }, ...(opts.branchIds ? { branchId: { in: opts.branchIds } } : {}) },
    orderBy: [{ dueDate: "asc" }, { number: "asc" }],
    select: { id: true, number: true, branchId: true, vendorId: true, dueDate: true, total: true, amountPaid: true, vendorInvoiceNo: true },
  });
  return bills.map((b) => ({
    id: b.id,
    number: b.number,
    vendorInvoiceNo: b.vendorInvoiceNo,
    branchId: b.branchId,
    vendorId: b.vendorId,
    dueDate: dateKeyOfDateColumn(b.dueDate),
    outstanding: toRupiah(b.total) - toRupiah(b.amountPaid),
  }));
}

export async function listBillPayments(db: Db, opts: { branchIds?: string[]; from: string; to: string }) {
  return db.billPayment.findMany({
    where: {
      ...(opts.branchIds ? { branchId: { in: opts.branchIds } } : {}),
      paymentDate: { gte: dateFromKey(opts.from), lte: dateFromKey(opts.to) },
    },
    orderBy: [{ paymentDate: "desc" }, { number: "desc" }],
    take: 300,
    select: {
      id: true,
      number: true,
      paymentDate: true,
      amount: true,
      reference: true,
      status: true,
      voidReason: true,
      branch: { select: { code: true } },
      vendor: { select: { id: true, name: true } },
      paymentAccount: { select: { code: true, name: true } },
      allocations: { select: { amount: true, bill: { select: { id: true, number: true } } } },
      journalEntries: { orderBy: { createdAt: "asc" }, select: { id: true, number: true } },
    },
  });
}

export async function apAging(db: Db, opts: { branchIds?: string[]; today: string }) {
  const bills = await db.bill.findMany({
    where: { status: { in: ["OPEN", "PARTIALLY_PAID"] }, ...(opts.branchIds ? { branchId: { in: opts.branchIds } } : {}) },
    select: { id: true, number: true, dueDate: true, total: true, amountPaid: true, vendor: { select: { id: true, name: true } } },
  });
  return buildAging(
    bills.map((b) => ({
      partyId: b.vendor.id,
      partyName: b.vendor.name,
      documentId: b.id,
      number: b.number,
      dueDate: dateKeyOfDateColumn(b.dueDate),
      outstanding: toRupiah(b.total) - toRupiah(b.amountPaid),
    })),
    opts.today,
  );
}

/** Vendor statement: bills (charges) and payments (credits) with a running balance. */
export async function vendorStatement(db: Db, opts: { vendorId: string; branchIds?: string[]; from: string; to: string }) {
  const branch = opts.branchIds ? { branchId: { in: opts.branchIds } } : {};
  const before = dateFromKey(opts.from);
  const [vendor, billsBefore, paymentsBefore, bills, payments] = await Promise.all([
    db.vendor.findUnique({ where: { id: opts.vendorId }, select: { id: true, code: true, name: true, paymentTermDays: true, taxId: true } }),
    db.bill.aggregate({ where: { vendorId: opts.vendorId, ...branch, status: { in: ["OPEN", "PARTIALLY_PAID", "PAID"] }, billDate: { lt: before } }, _sum: { total: true } }),
    db.billPayment.aggregate({ where: { vendorId: opts.vendorId, ...branch, status: "POSTED", paymentDate: { lt: before } }, _sum: { amount: true } }),
    db.bill.findMany({
      where: {
        vendorId: opts.vendorId,
        ...branch,
        status: { in: ["OPEN", "PARTIALLY_PAID", "PAID"] },
        billDate: { gte: before, lte: dateFromKey(opts.to) },
      },
      select: { id: true, number: true, vendorInvoiceNo: true, billDate: true, dueDate: true, total: true },
    }),
    db.billPayment.findMany({
      where: { vendorId: opts.vendorId, ...branch, status: "POSTED", paymentDate: { gte: before, lte: dateFromKey(opts.to) } },
      select: { id: true, number: true, paymentDate: true, amount: true, reference: true },
    }),
  ]);
  if (!vendor) return null;
  const opening = toRupiah(billsBefore._sum.total) - toRupiah(paymentsBefore._sum.amount);
  const entries = withRunningBalance(
    [
      ...bills.map((b) => ({
        date: dateKeyOfDateColumn(b.billDate),
        kind: "bill" as const,
        id: b.id,
        number: b.number,
        detail: [b.vendorInvoiceNo, `due ${dateKeyOfDateColumn(b.dueDate)}`].filter(Boolean).join(" · "),
        charge: toRupiah(b.total),
        credit: 0,
      })),
      ...payments.map((p) => ({
        date: dateKeyOfDateColumn(p.paymentDate),
        kind: "payment" as const,
        id: p.id,
        number: p.number,
        detail: p.reference ?? "",
        charge: 0,
        credit: toRupiah(p.amount),
      })),
    ],
    opening,
  );
  return { vendor, opening, entries, closing: entries.at(-1)?.balance ?? opening };
}

/** Default due date from the vendor's payment terms. */
export function dueDateFor(billDateKey: string, termDays: number) {
  return addDaysToKey(billDateKey, termDays);
}
