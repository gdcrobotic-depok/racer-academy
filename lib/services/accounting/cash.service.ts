import "server-only";
import type { Db } from "@/lib/db/prisma";
import { dateFromKey } from "@/lib/utils/dates";
import { Errors } from "@/lib/utils/errors";
import { toRupiah } from "@/lib/utils/money";
import type { CashAccountInput, CashTransferInput } from "@/lib/validations/finance-ops";
import { assertCashAccount, nextDocumentNumber } from "./doc-helpers";
import { postJournal, reverseJournal } from "./journal.service";
import { cashTransferPosting } from "./posting-rules";

/**
 * Cash management: the register of cash/bank accounts (each one a cash-equivalent GL
 * account), balances per branch, and transfers between accounts. Transfers post
 * Dr destination (+ bank charge) / Cr source in the same transaction.
 */

// ── Register & position ─────────────────────────────────────────────────────────

/** Every registered account with its GL balance per branch through `asOf`. */
export async function cashPosition(db: Db, opts: { branchIds?: string[]; asOf: string }) {
  const accounts = await db.cashAccount.findMany({
    orderBy: [{ isActive: "desc" }, { account: { code: "asc" } }],
    select: {
      id: true,
      kind: true,
      bankName: true,
      accountNumber: true,
      accountHolder: true,
      isActive: true,
      branchId: true,
      branch: { select: { code: true } },
      account: { select: { id: true, code: true, name: true } },
    },
  });
  const sums = await db.journalLine.groupBy({
    by: ["accountId", "branchId"],
    where: {
      accountId: { in: accounts.map((a) => a.account.id) },
      ...(opts.branchIds ? { branchId: { in: opts.branchIds } } : {}),
      journalEntry: { status: { in: ["POSTED", "REVERSED"] }, entryDate: { lte: dateFromKey(opts.asOf) } },
    },
    _sum: { debit: true, credit: true },
  });
  const branchIds = [...new Set(sums.map((s) => s.branchId))];
  const branches = await db.branch.findMany({ where: { id: { in: branchIds } }, select: { id: true, code: true } });
  const code = new Map(branches.map((b) => [b.id, b.code]));

  return accounts.map((a) => {
    const perBranch = sums
      .filter((s) => s.accountId === a.account.id)
      .map((s) => ({ branchId: s.branchId, branchCode: code.get(s.branchId) ?? "?", balance: toRupiah(s._sum.debit) - toRupiah(s._sum.credit) }))
      .filter((b) => b.balance !== 0)
      .sort((x, y) => x.branchCode.localeCompare(y.branchCode));
    return { ...a, perBranch, balance: perBranch.reduce((s, b) => s + b.balance, 0) };
  });
}

/** Options for forms: active cash/bank GL accounts (optionally including gateway clearing). */
export async function cashAccountOptions(db: Db, opts: { includeGateway?: boolean } = {}) {
  const rows = await db.cashAccount.findMany({
    where: { isActive: true, account: { isActive: true, isPostable: true }, ...(opts.includeGateway ? {} : { kind: { not: "GATEWAY" } }) },
    orderBy: { account: { code: "asc" } },
    select: { kind: true, branch: { select: { code: true } }, account: { select: { id: true, code: true, name: true } } },
  });
  return rows.map((r) => ({
    id: r.account.id,
    label: `${r.account.code} · ${r.account.name}${r.branch ? ` (${r.branch.code})` : ""}`,
    kind: r.kind,
  }));
}

/**
 * Registers a new cash / bank account and creates its GL account under "Aset Lancar":
 * cash and petty cash in 1-11xx, banks in 1-12xx (next free code in steps of 10).
 */
export async function createCashAccount(tx: Db, input: CashAccountInput) {
  const parent = await tx.account.findUnique({ where: { code: "1-1000" }, select: { id: true } });
  if (!parent) throw Errors.conflict("The chart of accounts has no 1-1000 (Aset Lancar) header. Run the seed.");

  const prefix = input.kind === "BANK" ? "1-12" : "1-11";
  const used = await tx.account.findMany({ where: { code: { startsWith: prefix } }, select: { code: true } });
  const numbers = used.map((u) => Number(u.code.slice(2))).filter((n) => Number.isInteger(n));
  const base = input.kind === "BANK" ? 1200 : 1100;
  let next = Math.max(base, ...numbers) + 10;
  next = Math.ceil(next / 10) * 10;
  if (next >= base + 100) throw Errors.conflict(`No free account codes left in ${prefix}xx. Add the GL account by hand.`);

  const account = await tx.account.create({
    data: {
      code: `1-${next}`,
      name: input.name,
      type: "ASSET",
      subtype: "CURRENT_ASSET",
      normalBalance: "DEBIT",
      cashFlowCategory: "CASH_EQUIVALENT",
      parentId: parent.id,
    },
    select: { id: true, code: true },
  });
  await tx.cashAccount.create({
    data: {
      accountId: account.id,
      kind: input.kind,
      branchId: input.branchId ?? null,
      bankName: input.bankName ?? null,
      accountNumber: input.accountNumber ?? null,
      accountHolder: input.accountHolder ?? null,
    },
  });
  return account;
}

export async function setCashAccountActive(tx: Db, input: { cashAccountId: string; active: boolean }) {
  const ca = await tx.cashAccount.findUnique({ where: { id: input.cashAccountId }, select: { kind: true, accountId: true } });
  if (!ca) throw Errors.notFound("Cash account");
  if (ca.kind === "GATEWAY" && !input.active) throw Errors.conflict("The gateway clearing account is used by online payments and can't be deactivated.");
  await tx.cashAccount.update({ where: { id: input.cashAccountId }, data: { isActive: input.active } });
  await tx.account.update({ where: { id: ca.accountId }, data: { isActive: input.active } });
}

// ── Transfers ───────────────────────────────────────────────────────────────────

export async function recordCashTransfer(tx: Db, input: CashTransferInput & { actorId: string }) {
  const [from, to] = await Promise.all([
    assertCashAccount(tx, input.fromAccountId, "fromAccountId", { allowGateway: true }),
    assertCashAccount(tx, input.toAccountId, "toAccountId"),
  ]);
  const number = await nextDocumentNumber(tx, "TRF", input.branchId, input.transferDate);
  const transfer = await tx.cashTransfer.create({
    data: {
      number,
      branchId: input.branchId,
      transferDate: dateFromKey(input.transferDate),
      fromAccountId: from.id,
      toAccountId: to.id,
      amount: input.amount,
      feeAmount: input.feeAmount,
      reference: input.reference ?? null,
      notes: input.notes ?? null,
      createdById: input.actorId,
    },
    select: { id: true, number: true },
  });
  await postJournal(tx, {
    branchId: input.branchId,
    entryDate: input.transferDate,
    description: `Transfer ${number}: ${from.name} → ${to.name}${input.reference ? ` (${input.reference})` : ""}`,
    sourceType: "CASH_TRANSFER",
    lines: cashTransferPosting({ fromAccountId: from.id, toAccountId: to.id, amount: input.amount, fee: input.feeAmount }),
    cashTransferId: transfer.id,
    createdById: input.actorId,
    mode: "manual",
  });
  return transfer;
}

export async function voidCashTransfer(tx: Db, input: { id: string; reason: string; voidOn: string; actorId: string }) {
  await tx.$queryRaw`select id from cash_transfers where id = ${input.id}::uuid for update`;
  const t = await tx.cashTransfer.findUnique({
    where: { id: input.id },
    select: { status: true, journalEntries: { where: { sourceType: "CASH_TRANSFER", status: "POSTED" }, select: { id: true } } },
  });
  if (!t) throw Errors.notFound("Transfer");
  if (t.status === "VOID") return;
  for (const e of t.journalEntries) {
    await reverseJournal(tx, { entryId: e.id, reverseOn: input.voidOn, reason: `Transfer voided: ${input.reason}`, actorId: input.actorId, mode: "manual" });
  }
  await tx.cashTransfer.update({ where: { id: input.id }, data: { status: "VOID", voidedAt: new Date(), voidReason: input.reason } });
}

export async function listCashTransfers(db: Db, opts: { branchIds?: string[]; from: string; to: string }) {
  return db.cashTransfer.findMany({
    where: {
      ...(opts.branchIds ? { branchId: { in: opts.branchIds } } : {}),
      transferDate: { gte: dateFromKey(opts.from), lte: dateFromKey(opts.to) },
    },
    orderBy: [{ transferDate: "desc" }, { number: "desc" }],
    take: 300,
    select: {
      id: true,
      number: true,
      transferDate: true,
      amount: true,
      feeAmount: true,
      reference: true,
      notes: true,
      status: true,
      voidReason: true,
      branch: { select: { code: true } },
      fromAccount: { select: { code: true, name: true } },
      toAccount: { select: { code: true, name: true } },
      createdBy: { select: { fullName: true } },
      journalEntries: { orderBy: { createdAt: "asc" }, select: { id: true, number: true } },
    },
  });
}
