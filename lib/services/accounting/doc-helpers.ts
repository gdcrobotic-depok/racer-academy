import "server-only";
import type { Db } from "@/lib/db/prisma";
import { dateFromKey } from "@/lib/utils/dates";
import { Errors } from "@/lib/utils/errors";

/** BILL/BDG/202611/0001 — per branch, prefix and month (SECURITY DEFINER, finance-checked). */
export async function nextDocumentNumber(tx: Db, prefix: string, branchId: string, dateKey: string): Promise<string> {
  const rows = await tx.$queryRaw<{ number: string }[]>`
    select public.next_document_number(${prefix}, ${branchId}::uuid, ${dateFromKey(dateKey)}::date) as number`;
  return rows[0]!.number;
}

/**
 * A cash or bank account money can be paid from / into. Gateway clearing is excluded
 * unless `allowGateway` (it only moves through settlements and transfers).
 */
export async function assertCashAccount(tx: Db, accountId: string, field: string, opts: { allowGateway?: boolean } = {}) {
  const a = await tx.account.findUnique({
    where: { id: accountId },
    select: { id: true, code: true, name: true, cashFlowCategory: true, systemKey: true, isPostable: true, isActive: true },
  });
  if (!a || a.cashFlowCategory !== "CASH_EQUIVALENT" || !a.isPostable || !a.isActive || (!opts.allowGateway && a.systemKey === "GATEWAY_CLEARING")) {
    throw Errors.validation("Choose an active cash or bank account", { [field]: ["Not a cash/bank account"] });
  }
  return a;
}

/** Bill lines may hit expense accounts or non-cash assets (equipment, prepaid rent, inventory). */
export async function assertBillLineAccounts(tx: Db, accountIds: string[]) {
  const rows = await tx.account.findMany({
    where: { id: { in: [...new Set(accountIds)] } },
    select: { id: true, code: true, type: true, isPostable: true, isActive: true, cashFlowCategory: true },
  });
  for (const id of accountIds) {
    const a = rows.find((r) => r.id === id);
    const ok = a && a.isPostable && a.isActive && (a.type === "EXPENSE" || (a.type === "ASSET" && a.cashFlowCategory !== "CASH_EQUIVALENT"));
    if (!ok) throw Errors.validation(`Account ${a?.code ?? id} can't be used on a bill`, { lines: ["Use an expense or non-cash asset account"] });
  }
}

/** Accounts a bank adjustment may be booked against (anything postable except cash). */
export async function assertCounterAccount(tx: Db, accountId: string) {
  const a = await tx.account.findUnique({
    where: { id: accountId },
    select: { isPostable: true, isActive: true, cashFlowCategory: true },
  });
  if (!a || !a.isPostable || !a.isActive || a.cashFlowCategory === "CASH_EQUIVALENT") {
    throw Errors.validation("Choose an income, expense or other non-cash account", { counterAccountId: ["Not allowed"] });
  }
}
