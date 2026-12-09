import "server-only";
import type { Db } from "@/lib/db/prisma";
import { addDaysToKey, dateFromKey, dateKeyOfDateColumn } from "@/lib/utils/dates";
import { Errors } from "@/lib/utils/errors";
import { toRupiah } from "@/lib/utils/money";
import type { BankStatementImportInput } from "@/lib/validations/finance-ops";
import { assertCounterAccount } from "./doc-helpers";
import { postJournal } from "./journal.service";
import { bankAdjustmentPosting } from "./posting-rules";
import { reconciliationSummary, statementDifference, suggestMatches } from "./subledger-math";

/**
 * Bank reconciliation: an imported statement for one cash account + branch is matched
 * line-by-line against posted GL lines on that account (bank_statement_lines.journal_line_id
 * is unique, so a GL line is matched at most once). Unexplained bank items (fees, interest)
 * become BANK_ADJUSTMENT journals that are matched immediately.
 */

const MATCH_WINDOW_DAYS = 7;

export async function importBankStatement(tx: Db, input: BankStatementImportInput & { actorId: string }) {
  const ca = await tx.cashAccount.findUnique({
    where: { id: input.cashAccountId },
    select: { isActive: true, branchId: true, account: { select: { id: true } } },
  });
  if (!ca?.isActive) throw Errors.validation("Choose an active cash/bank account", { cashAccountId: ["Inactive or missing"] });
  if (ca.branchId && ca.branchId !== input.branchId) throw Errors.validation("This account belongs to another branch", { branchId: ["Mismatch"] });

  const overlap = await tx.bankStatement.findFirst({
    where: {
      cashAccountId: input.cashAccountId,
      branchId: input.branchId,
      periodStart: { lte: dateFromKey(input.periodEnd) },
      periodEnd: { gte: dateFromKey(input.periodStart) },
    },
    select: { periodStart: true, periodEnd: true },
  });
  if (overlap) {
    throw Errors.conflict(
      `A statement for ${dateKeyOfDateColumn(overlap.periodStart)} – ${dateKeyOfDateColumn(overlap.periodEnd)} already overlaps this period.`,
    );
  }

  const statement = await tx.bankStatement.create({
    data: {
      cashAccountId: input.cashAccountId,
      branchId: input.branchId,
      periodStart: dateFromKey(input.periodStart),
      periodEnd: dateFromKey(input.periodEnd),
      openingBalance: input.openingBalance,
      closingBalance: input.closingBalance,
      importedById: input.actorId,
      lines: {
        create: input.lines.map((l, i) => ({
          lineNo: i + 1,
          txnDate: dateFromKey(l.date),
          description: l.description,
          reference: l.reference ?? null,
          amount: l.amount,
        })),
      },
    },
    select: { id: true },
  });
  const matched = await autoMatchStatement(tx, { statementId: statement.id, actorId: input.actorId });
  return {
    id: statement.id,
    matched,
    difference: statementDifference(
      input.openingBalance,
      input.lines.map((l) => l.amount),
      input.closingBalance,
    ),
  };
}

async function loadStatement(db: Db, statementId: string) {
  const s = await db.bankStatement.findUnique({
    where: { id: statementId },
    select: {
      id: true,
      status: true,
      branchId: true,
      periodStart: true,
      periodEnd: true,
      openingBalance: true,
      closingBalance: true,
      reconciledAt: true,
      cashAccount: { select: { id: true, kind: true, bankName: true, accountNumber: true, account: { select: { id: true, code: true, name: true } } } },
      branch: { select: { code: true, name: true } },
      lines: {
        orderBy: [{ txnDate: "asc" }, { lineNo: "asc" }],
        select: {
          id: true,
          lineNo: true,
          txnDate: true,
          description: true,
          reference: true,
          amount: true,
          journalLineId: true,
          journalLine: { select: { journalEntry: { select: { id: true, number: true, description: true, entryDate: true } } } },
        },
      },
    },
  });
  if (!s) throw Errors.notFound("Statement");
  return s;
}

/** Posted GL lines on the account/branch in the window that no statement line has claimed. */
async function unmatchedLedgerLines(db: Db, opts: { accountId: string; branchId: string; from: string; to: string }) {
  const lines = await db.journalLine.findMany({
    where: {
      accountId: opts.accountId,
      branchId: opts.branchId,
      bankMatch: { is: null },
      journalEntry: {
        // A reversed entry and its reversal net to zero and never reach the bank.
        status: "POSTED",
        reversalOfId: null,
        entryDate: { gte: dateFromKey(opts.from), lte: dateFromKey(opts.to) },
      },
    },
    orderBy: [{ journalEntry: { entryDate: "asc" } }, { lineNo: "asc" }],
    select: {
      id: true,
      debit: true,
      credit: true,
      memo: true,
      journalEntry: { select: { id: true, number: true, description: true, entryDate: true, sourceType: true } },
    },
  });
  return lines.map((l) => ({
    id: l.id,
    date: dateKeyOfDateColumn(l.journalEntry.entryDate),
    amount: toRupiah(l.debit) - toRupiah(l.credit),
    entryId: l.journalEntry.id,
    number: l.journalEntry.number,
    description: l.journalEntry.description,
    sourceType: l.journalEntry.sourceType,
    memo: l.memo,
  }));
}

export async function autoMatchStatement(tx: Db, input: { statementId: string; actorId: string }) {
  const s = await loadStatement(tx, input.statementId);
  if (s.status === "RECONCILED") return 0;
  const start = dateKeyOfDateColumn(s.periodStart);
  const end = dateKeyOfDateColumn(s.periodEnd);
  const ledger = await unmatchedLedgerLines(tx, {
    accountId: s.cashAccount.account.id,
    branchId: s.branchId,
    from: addDaysToKey(start, -MATCH_WINDOW_DAYS),
    to: addDaysToKey(end, MATCH_WINDOW_DAYS),
  });
  const open = s.lines.filter((l) => !l.journalLineId).map((l) => ({ id: l.id, date: dateKeyOfDateColumn(l.txnDate), amount: toRupiah(l.amount) }));
  const pairs = suggestMatches(open, ledger, MATCH_WINDOW_DAYS);
  for (const p of pairs) {
    await tx.bankStatementLine.update({
      where: { id: p.statementLineId },
      data: { journalLineId: p.journalLineId, matchedAt: new Date(), matchedById: input.actorId },
    });
  }
  return pairs.length;
}

export async function matchStatementLine(tx: Db, input: { statementLineId: string; journalLineId: string; actorId: string }) {
  const line = await tx.bankStatementLine.findUnique({
    where: { id: input.statementLineId },
    select: { amount: true, journalLineId: true, statement: { select: { status: true, branchId: true, cashAccount: { select: { accountId: true } } } } },
  });
  if (!line) throw Errors.notFound("Statement line");
  if (line.statement.status === "RECONCILED") throw Errors.conflict("This statement is already reconciled.");
  if (line.journalLineId) throw Errors.conflict("This line is already matched. Unmatch it first.");

  const gl = await tx.journalLine.findUnique({
    where: { id: input.journalLineId },
    select: { accountId: true, branchId: true, debit: true, credit: true, bankMatch: { select: { id: true } }, journalEntry: { select: { status: true } } },
  });
  if (!gl || gl.accountId !== line.statement.cashAccount.accountId || gl.branchId !== line.statement.branchId) {
    throw Errors.validation("That ledger line isn't on this bank account and branch.");
  }
  if (gl.bankMatch) throw Errors.conflict("That ledger line is already matched to another statement line.");
  if (toRupiah(gl.debit) - toRupiah(gl.credit) !== toRupiah(line.amount)) throw Errors.validation("Amounts differ. Match only identical amounts, or post an adjustment.");

  await tx.bankStatementLine.update({
    where: { id: input.statementLineId },
    data: { journalLineId: input.journalLineId, matchedAt: new Date(), matchedById: input.actorId },
  });
}

export async function unmatchStatementLine(tx: Db, statementLineId: string) {
  const line = await tx.bankStatementLine.findUnique({ where: { id: statementLineId }, select: { statement: { select: { status: true } } } });
  if (!line) throw Errors.notFound("Statement line");
  if (line.statement.status === "RECONCILED") throw Errors.conflict("Reopen the statement before changing matches.");
  await tx.bankStatementLine.update({ where: { id: statementLineId }, data: { journalLineId: null, matchedAt: null, matchedById: null } });
}

/** Books an unexplained bank line (fee, interest, correction) and matches it at once. */
export async function createBankAdjustment(
  tx: Db,
  input: { statementLineId: string; counterAccountId: string; memo?: string; actorId: string },
) {
  const line = await tx.bankStatementLine.findUnique({
    where: { id: input.statementLineId },
    select: {
      id: true,
      txnDate: true,
      description: true,
      amount: true,
      journalLineId: true,
      statement: { select: { status: true, branchId: true, cashAccount: { select: { accountId: true } } } },
    },
  });
  if (!line) throw Errors.notFound("Statement line");
  if (line.statement.status === "RECONCILED") throw Errors.conflict("This statement is already reconciled.");
  if (line.journalLineId) throw Errors.conflict("This line is already matched.");
  await assertCounterAccount(tx, input.counterAccountId);

  const bankAccountId = line.statement.cashAccount.accountId;
  const entry = await postJournal(tx, {
    branchId: line.statement.branchId,
    entryDate: dateKeyOfDateColumn(line.txnDate),
    description: `Bank: ${input.memo || line.description}`,
    sourceType: "BANK_ADJUSTMENT",
    lines: bankAdjustmentPosting({ bankAccountId, counterAccountId: input.counterAccountId, amount: toRupiah(line.amount), memo: line.description.slice(0, 200) }),
    bankLineId: line.id,
    createdById: input.actorId,
    mode: "manual",
  });
  const bankLine = await tx.journalLine.findFirstOrThrow({ where: { journalEntryId: entry.id, accountId: bankAccountId }, select: { id: true } });
  await tx.bankStatementLine.update({ where: { id: line.id }, data: { journalLineId: bankLine.id, matchedAt: new Date(), matchedById: input.actorId } });
  return entry;
}

/** Everything the reconciliation screen needs, including the summary and candidates. */
export async function reconciliationView(db: Db, statementId: string) {
  const s = await loadStatement(db, statementId);
  const start = dateKeyOfDateColumn(s.periodStart);
  const end = dateKeyOfDateColumn(s.periodEnd);
  const accountId = s.cashAccount.account.id;

  const [glToEnd, ledger] = await Promise.all([
    db.journalLine.aggregate({
      where: { accountId, branchId: s.branchId, journalEntry: { status: { in: ["POSTED", "REVERSED"] }, entryDate: { lte: dateFromKey(end) } } },
      _sum: { debit: true, credit: true },
    }),
    unmatchedLedgerLines(db, { accountId, branchId: s.branchId, from: addDaysToKey(start, -MATCH_WINDOW_DAYS), to: addDaysToKey(end, MATCH_WINDOW_DAYS) }),
  ]);

  const lines = s.lines.map((l) => ({
    id: l.id,
    date: dateKeyOfDateColumn(l.txnDate),
    description: l.description,
    reference: l.reference,
    amount: toRupiah(l.amount),
    matched: l.journalLine
      ? { entryId: l.journalLine.journalEntry.id, number: l.journalLine.journalEntry.number, description: l.journalLine.journalEntry.description }
      : null,
  }));
  const inPeriod = ledger.filter((g) => g.date >= start && g.date <= end);
  const glBalanceAtEnd = toRupiah(glToEnd._sum.debit) - toRupiah(glToEnd._sum.credit);
  const opening = toRupiah(s.openingBalance);
  const closing = toRupiah(s.closingBalance);
  const summary = reconciliationSummary({
    statementClosing: closing,
    glBalanceAtEnd,
    unmatchedLedger: inPeriod.map((g) => g.amount),
    unmatchedStatementLines: lines.filter((l) => !l.matched).length,
  });

  return {
    id: s.id,
    status: s.status,
    branchId: s.branchId,
    branch: s.branch,
    account: s.cashAccount,
    periodStart: start,
    periodEnd: end,
    opening,
    closing,
    reconciledAt: s.reconciledAt,
    lines,
    /** Candidates for manual matching (window ±7 days). */
    ledger,
    inPeriodUnmatched: inPeriod,
    glBalanceAtEnd,
    statementCheck: statementDifference(
      opening,
      lines.map((l) => l.amount),
      closing,
    ),
    summary,
  };
}

export async function setStatementReconciled(tx: Db, input: { statementId: string; reconciled: boolean }) {
  if (input.reconciled) {
    const view = await reconciliationView(tx, input.statementId);
    if (!view.summary.balanced) {
      throw Errors.conflict(
        view.summary.difference !== 0
          ? `Still a difference of ${view.summary.difference}. Match or adjust the remaining items first.`
          : "Every statement line must be matched or adjusted first.",
      );
    }
  }
  await tx.bankStatement.update({
    where: { id: input.statementId },
    data: { status: input.reconciled ? "RECONCILED" : "OPEN", reconciledAt: input.reconciled ? new Date() : null },
  });
}

export async function deleteBankStatement(tx: Db, statementId: string) {
  const s = await tx.bankStatement.findUnique({
    where: { id: statementId },
    select: { status: true, lines: { where: { journalEntries: { some: {} } }, select: { id: true }, take: 1 } },
  });
  if (!s) throw Errors.notFound("Statement");
  if (s.status === "RECONCILED") throw Errors.conflict("Reopen the statement before deleting it.");
  if (s.lines.length > 0) throw Errors.conflict("Adjustments were posted from this statement. Reverse them in Journals first, or keep the statement.");
  await tx.bankStatement.delete({ where: { id: statementId } });
}

export async function listBankStatements(db: Db, opts: { branchIds?: string[] }) {
  const rows = await db.bankStatement.findMany({
    where: opts.branchIds ? { branchId: { in: opts.branchIds } } : {},
    orderBy: [{ periodEnd: "desc" }],
    take: 100,
    select: {
      id: true,
      status: true,
      periodStart: true,
      periodEnd: true,
      openingBalance: true,
      closingBalance: true,
      reconciledAt: true,
      branch: { select: { code: true } },
      cashAccount: { select: { bankName: true, accountNumber: true, account: { select: { code: true, name: true } } } },
      _count: { select: { lines: true } },
      lines: { where: { journalLineId: null }, select: { id: true } },
    },
  });
  return rows.map(({ lines, ...r }) => ({ ...r, unmatched: lines.length }));
}
