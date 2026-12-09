import "server-only";
import type { Db } from "@/lib/db/prisma";
import { dateFromKey, zonedTimeToUtc } from "@/lib/utils/dates";
import { Errors } from "@/lib/utils/errors";

/**
 * Expense lifecycle: DRAFT → APPROVED (accrual: Dr expense / Cr A/P) → PAID (Dr A/P / Cr cash).
 * Journals are posted by the ledger projection (postExpense) right after each step commits.
 */

async function assertAccounts(tx: Db, categoryAccountId: string, paymentAccountId?: string | null) {
  const [category, payment] = await Promise.all([
    tx.account.findUnique({ where: { id: categoryAccountId }, select: { type: true, isPostable: true, isActive: true } }),
    paymentAccountId
      ? tx.account.findUnique({ where: { id: paymentAccountId }, select: { cashFlowCategory: true, isPostable: true, isActive: true } })
      : Promise.resolve(null),
  ]);
  if (!category || category.type !== "EXPENSE" || !category.isPostable || !category.isActive) {
    throw Errors.validation("Pick an active expense account", { categoryAccountId: ["Not an expense account"] });
  }
  if (paymentAccountId && (!payment || payment.cashFlowCategory !== "CASH_EQUIVALENT" || !payment.isPostable || !payment.isActive)) {
    throw Errors.validation("Pay from a cash or bank account", { paymentAccountId: ["Not a cash/bank account"] });
  }
}

export interface CreateExpenseInput {
  branchId: string;
  expenseDate: string;
  categoryAccountId: string;
  vendorName?: string;
  description: string;
  amount: number;
  taxAmount: number;
  /** Finance can record an already-paid expense in one step. */
  payNow: boolean;
  paymentAccountId?: string;
  actorId: string;
}

export async function createExpense(tx: Db, input: CreateExpenseInput) {
  await assertAccounts(tx, input.categoryAccountId, input.payNow ? input.paymentAccountId : null);
  const now = new Date();
  return tx.expense.create({
    data: {
      branchId: input.branchId,
      expenseDate: dateFromKey(input.expenseDate),
      categoryAccountId: input.categoryAccountId,
      paymentAccountId: input.payNow ? input.paymentAccountId : null,
      vendorName: input.vendorName || null,
      description: input.description,
      amount: input.amount,
      taxAmount: input.taxAmount,
      status: input.payNow ? "PAID" : "APPROVED",
      createdById: input.actorId,
      approvedById: input.actorId,
      approvedAt: now,
      paidAt: input.payNow ? zonedTimeToUtc(input.expenseDate, 12 * 60, "Asia/Jakarta") : null,
    },
    select: { id: true },
  });
}

export async function changeExpenseStatus(
  tx: Db,
  input: { expenseId: string; action: "approve" | "pay" | "void"; paymentAccountId?: string; paidOn?: string; actorId: string },
) {
  const e = await tx.expense.findUnique({
    where: { id: input.expenseId },
    select: { status: true, categoryAccountId: true, branch: { select: { timezone: true } } },
  });
  if (!e) throw Errors.notFound("Expense");

  switch (input.action) {
    case "approve":
      if (e.status !== "DRAFT") throw Errors.conflict("Only draft expenses can be approved.");
      await tx.expense.update({
        where: { id: input.expenseId },
        data: { status: "APPROVED", approvedById: input.actorId, approvedAt: new Date() },
      });
      return;
    case "pay":
      if (e.status !== "APPROVED") throw Errors.conflict("Approve the expense before paying it.");
      if (!input.paymentAccountId || !input.paidOn) throw Errors.validation("Choose the account and date paid.");
      await assertAccounts(tx, e.categoryAccountId, input.paymentAccountId);
      await tx.expense.update({
        where: { id: input.expenseId },
        data: { status: "PAID", paymentAccountId: input.paymentAccountId, paidAt: zonedTimeToUtc(input.paidOn, 12 * 60, e.branch.timezone) },
      });
      return;
    case "void":
      if (e.status === "VOID") return;
      await tx.expense.update({ where: { id: input.expenseId }, data: { status: "VOID" } });
      return;
  }
}

export async function listExpenses(db: Db, opts: { branchIds?: string[]; from: string; to: string; status?: string }) {
  return db.expense.findMany({
    where: {
      ...(opts.branchIds ? { branchId: { in: opts.branchIds } } : {}),
      expenseDate: { gte: dateFromKey(opts.from), lte: dateFromKey(opts.to) },
      ...(opts.status ? { status: opts.status as "PAID" } : {}),
    },
    orderBy: [{ expenseDate: "desc" }, { createdAt: "desc" }],
    take: 300,
    select: {
      id: true,
      expenseDate: true,
      vendorName: true,
      description: true,
      amount: true,
      taxAmount: true,
      status: true,
      paidAt: true,
      branch: { select: { code: true } },
      categoryAccount: { select: { code: true, name: true } },
      paymentAccount: { select: { code: true, name: true } },
      createdBy: { select: { fullName: true } },
      journalEntries: { where: { status: "POSTED" }, select: { id: true, number: true } },
    },
  });
}
