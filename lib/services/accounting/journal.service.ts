import "server-only";
import type { Db } from "@/lib/db/prisma";
import { addDaysToKey, addMonthsToKey, dateFromKey, dateKeyInZone, DEFAULT_TIMEZONE } from "@/lib/utils/dates";
import { AppError, Errors } from "@/lib/utils/errors";
import { assertBalanced, refId, reverseLines, type LineSpec } from "./posting-rules";

export type JournalSourceValue =
  | "MANUAL"
  | "INVOICE"
  | "PAYMENT"
  | "REFUND"
  | "EXPENSE"
  | "REVENUE_RECOGNITION"
  | "DEPRECIATION"
  | "GATEWAY_PAYOUT"
  | "OPENING_BALANCE"
  | "ADJUSTMENT"
  | "REVERSAL"
  | "BILL"
  | "BILL_PAYMENT"
  | "CREDIT_NOTE"
  | "WRITE_OFF"
  | "CUSTOMER_CREDIT"
  | "CASH_TRANSFER"
  | "BANK_ADJUSTMENT"
  | "SCHOOL_INVOICE"
  | "SCHOOL_PAYMENT";

/** The business document a journal entry belongs to (at most one is set). */
export interface JournalDocumentLinks {
  invoiceId?: string | null;
  paymentId?: string | null;
  expenseId?: string | null;
  billId?: string | null;
  billPaymentId?: string | null;
  arAdjustmentId?: string | null;
  cashTransferId?: string | null;
  bankLineId?: string | null;
  schoolInvoiceId?: string | null;
  schoolPaymentId?: string | null;
}

export interface PostJournalInput extends JournalDocumentLinks {
  branchId: string;
  entryDate: string;
  description: string;
  sourceType: JournalSourceValue;
  lines: LineSpec[];
  reversalOfId?: string | null;
  createdById: string | null;
  /**
   * system: postings for a closed/locked month move to today (documents keep their own date).
   * manual: finance may post into a CLOSED month (soft close) but never a LOCKED one.
   */
  mode: "system" | "manual";
}

async function resolveAccounts(tx: Db, lines: LineSpec[]): Promise<Map<string, string>> {
  const keys = [...new Set(lines.flatMap((l) => ("systemKey" in l.account ? [l.account.systemKey] : [])))];
  const ids = [...new Set(lines.flatMap((l) => ("accountId" in l.account ? [l.account.accountId] : [])))];

  const rows = await tx.account.findMany({
    where: { OR: [{ systemKey: { in: keys } }, { id: { in: ids } }] },
    select: { id: true, code: true, systemKey: true, isPostable: true, isActive: true },
  });

  const map = new Map<string, string>();
  for (const l of lines) {
    const k = refId(l.account);
    if (map.has(k)) continue;
    const row =
      "systemKey" in l.account
        ? rows.find((r) => r.systemKey === (l.account as { systemKey: string }).systemKey)
        : rows.find((r) => r.id === (l.account as { accountId: string }).accountId);
    if (!row) {
      throw "systemKey" in l.account
        ? new AppError("INTERNAL", `Chart of accounts has no account with key ${l.account.systemKey}. Run the seed.`)
        : Errors.validation("Account not found");
    }
    if (!row.isPostable || !row.isActive) throw Errors.validation(`Account ${row.code} is a header or inactive and cannot be posted to.`);
    map.set(k, row.id);
  }
  return map;
}

/** Finds (or opens) the fiscal period for a date and applies the close/lock rules. */
async function resolvePeriod(tx: Db, dateKey: string, mode: PostJournalInput["mode"]): Promise<{ periodId: string; entryDate: string }> {
  const ensure = async (key: string) => {
    const [year, month] = key.split("-").map(Number) as [number, number];
    const start = `${key.slice(0, 7)}-01`;
    return tx.fiscalPeriod.upsert({
      where: { year_month: { year, month } },
      update: {},
      create: { year, month, startDate: dateFromKey(start), endDate: dateFromKey(addDaysToKey(addMonthsToKey(start, 1), -1)) },
      select: { id: true, status: true, year: true, month: true },
    });
  };

  const period = await ensure(dateKey);
  if (period.status === "OPEN" || (period.status === "CLOSED" && mode === "manual")) {
    return { periodId: period.id, entryDate: dateKey };
  }
  if (mode === "manual") throw Errors.conflict(`Fiscal period ${period.year}-${String(period.month).padStart(2, "0")} is locked.`);

  const today = dateKeyInZone(new Date(), DEFAULT_TIMEZONE);
  const current = await ensure(today);
  if (current.status !== "OPEN") throw new AppError("CONFLICT", "The current fiscal period is not open; reopen it to post.");
  return { periodId: current.id, entryDate: today };
}

/** Creates a POSTED journal entry. Balance and period rules are re-checked by DB triggers at commit. */
export async function postJournal(tx: Db, input: PostJournalInput) {
  try {
    assertBalanced(input.lines);
  } catch (error) {
    throw Errors.validation((error as Error).message);
  }

  const accounts = await resolveAccounts(tx, input.lines);
  const { periodId, entryDate } = await resolvePeriod(tx, input.entryDate, input.mode);

  const numbered = await tx.$queryRaw<{ number: string }[]>`
    select public.next_journal_number(${input.branchId}::uuid, ${dateFromKey(entryDate)}::date) as number`;
  const number = numbered[0]!.number;

  const description =
    entryDate === input.entryDate ? input.description : `${input.description} (document date ${input.entryDate}; period closed)`;

  const entry = await tx.journalEntry.create({
    data: {
      number,
      branchId: input.branchId,
      fiscalPeriodId: periodId,
      entryDate: dateFromKey(entryDate),
      description: description.slice(0, 500),
      sourceType: input.sourceType,
      status: "DRAFT",
      invoiceId: input.invoiceId ?? null,
      paymentId: input.paymentId ?? null,
      expenseId: input.expenseId ?? null,
      billId: input.billId ?? null,
      billPaymentId: input.billPaymentId ?? null,
      arAdjustmentId: input.arAdjustmentId ?? null,
      cashTransferId: input.cashTransferId ?? null,
      bankLineId: input.bankLineId ?? null,
      schoolInvoiceId: input.schoolInvoiceId ?? null,
      schoolPaymentId: input.schoolPaymentId ?? null,
      reversalOfId: input.reversalOfId ?? null,
      createdById: input.createdById,
      lines: {
        create: input.lines.map((l, i) => ({
          lineNo: i + 1,
          accountId: accounts.get(refId(l.account))!,
          branchId: input.branchId,
          debit: l.debit,
          credit: l.credit,
          memo: l.memo?.slice(0, 300),
        })),
      },
    },
    select: { id: true },
  });

  await tx.journalEntry.update({
    where: { id: entry.id },
    data: { status: "POSTED", postedAt: new Date(), postedById: input.createdById },
  });
  return { id: entry.id, number, entryDate };
}

/** Posts the mirror entry and marks the original REVERSED (the only change a posted entry allows). */
export async function reverseJournal(
  tx: Db,
  input: { entryId: string; reverseOn: string; reason: string; actorId: string | null; mode: PostJournalInput["mode"] },
) {
  const original = await tx.journalEntry.findUnique({
    where: { id: input.entryId },
    select: {
      id: true,
      number: true,
      status: true,
      branchId: true,
      invoiceId: true,
      paymentId: true,
      expenseId: true,
      billId: true,
      billPaymentId: true,
      arAdjustmentId: true,
      cashTransferId: true,
      bankLineId: true,
      schoolInvoiceId: true,
      schoolPaymentId: true,
      reversedBy: { select: { id: true } },
      lines: { orderBy: { lineNo: "asc" }, select: { accountId: true, debit: true, credit: true, memo: true } },
    },
  });
  if (!original) throw Errors.notFound("Journal entry");
  if (original.status !== "POSTED" || original.reversedBy) throw Errors.conflict(`${original.number} is already reversed.`);

  const lines: LineSpec[] = reverseLines(
    original.lines.map((l) => ({
      account: { accountId: l.accountId },
      debit: Math.round(Number(l.debit)),
      credit: Math.round(Number(l.credit)),
      memo: l.memo ?? undefined,
    })),
  );

  const reversal = await postJournal(tx, {
    branchId: original.branchId,
    entryDate: input.reverseOn,
    description: `Reversal of ${original.number}: ${input.reason}`,
    sourceType: "REVERSAL",
    lines,
    invoiceId: original.invoiceId,
    paymentId: original.paymentId,
    expenseId: original.expenseId,
    billId: original.billId,
    billPaymentId: original.billPaymentId,
    arAdjustmentId: original.arAdjustmentId,
    cashTransferId: original.cashTransferId,
    bankLineId: original.bankLineId,
    schoolInvoiceId: original.schoolInvoiceId,
    schoolPaymentId: original.schoolPaymentId,
    reversalOfId: original.id,
    createdById: input.actorId,
    mode: input.mode,
  });
  await tx.journalEntry.update({ where: { id: original.id }, data: { status: "REVERSED" } });
  return reversal;
}

// ── Queries ─────────────────────────────────────────────────────────────────────

export async function listJournals(
  db: Db,
  opts: { branchIds?: string[]; from: string; to: string; source?: string; take?: number },
) {
  return db.journalEntry.findMany({
    where: {
      ...(opts.branchIds ? { branchId: { in: opts.branchIds } } : {}),
      entryDate: { gte: dateFromKey(opts.from), lte: dateFromKey(opts.to) },
      status: { in: ["POSTED", "REVERSED"] },
      ...(opts.source ? { sourceType: opts.source as JournalSourceValue } : {}),
    },
    orderBy: [{ entryDate: "desc" }, { number: "desc" }],
    take: opts.take ?? 200,
    select: {
      id: true,
      number: true,
      entryDate: true,
      description: true,
      sourceType: true,
      status: true,
      branch: { select: { code: true } },
      lines: { select: { debit: true } },
    },
  });
}

export async function getJournal(db: Db, entryId: string) {
  return db.journalEntry.findUnique({
    where: { id: entryId },
    select: {
      id: true,
      number: true,
      entryDate: true,
      description: true,
      sourceType: true,
      status: true,
      branchId: true,
      postedAt: true,
      branch: { select: { name: true } },
      fiscalPeriod: { select: { year: true, month: true, status: true } },
      invoice: { select: { id: true, number: true } },
      payment: { select: { id: true, orderId: true } },
      expense: { select: { id: true, description: true } },
      reversalOf: { select: { id: true, number: true } },
      reversedBy: { select: { id: true, number: true } },
      createdBy: { select: { fullName: true } },
      lines: {
        orderBy: { lineNo: "asc" },
        select: { id: true, debit: true, credit: true, memo: true, account: { select: { id: true, code: true, name: true } } },
      },
    },
  });
}

