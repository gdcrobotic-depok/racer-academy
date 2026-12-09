import "server-only";
import type { Db } from "@/lib/db/prisma";
import { Prisma } from "@/lib/generated/prisma/client";
import { addDaysToKey, addMonthsToKey, dateFromKey, dateKeyOfDateColumn } from "@/lib/utils/dates";
import { toRupiah } from "@/lib/utils/money";
import {
  buildBalanceSheet,
  buildCashFlow,
  buildProfitAndLoss,
  cashBalance,
  naturalBalance,
  type AccountInfo,
  type Sums,
} from "./report-math";

export interface Scope {
  /** undefined = every branch the caller may see (RLS still applies). */
  branchIds?: string[];
}

export async function loadAccounts(db: Db) {
  const rows = await db.account.findMany({
    orderBy: { code: "asc" },
    select: {
      id: true,
      code: true,
      name: true,
      type: true,
      subtype: true,
      normalBalance: true,
      cashFlowCategory: true,
      parentId: true,
      isPostable: true,
      isActive: true,
      systemKey: true,
    },
  });
  return rows;
}
type AccountRow = Awaited<ReturnType<typeof loadAccounts>>[number];
const asInfo = (rows: AccountRow[]): AccountInfo[] => rows;

/** Σ debit / Σ credit per account over posted lines (reversed entries + their reversals net to zero). */
export async function sumsByAccount(db: Db, opts: Scope & { from?: string; to: string }): Promise<Sums> {
  const groups = await db.journalLine.groupBy({
    by: ["accountId"],
    where: {
      ...(opts.branchIds ? { branchId: { in: opts.branchIds } } : {}),
      journalEntry: {
        status: { in: ["POSTED", "REVERSED"] },
        entryDate: { ...(opts.from ? { gte: dateFromKey(opts.from) } : {}), lte: dateFromKey(opts.to) },
      },
    },
    _sum: { debit: true, credit: true },
  });
  return new Map(groups.map((g) => [g.accountId, { debit: toRupiah(g._sum.debit), credit: toRupiah(g._sum.credit) }]));
}

export async function profitAndLossReport(db: Db, opts: Scope & { from: string; to: string }) {
  const [accounts, sums] = await Promise.all([loadAccounts(db), sumsByAccount(db, opts)]);
  return buildProfitAndLoss(asInfo(accounts), sums);
}

export async function balanceSheetReport(db: Db, opts: Scope & { asOf: string }) {
  const [accounts, sums] = await Promise.all([loadAccounts(db), sumsByAccount(db, { ...opts, to: opts.asOf })]);
  return buildBalanceSheet(asInfo(accounts), sums);
}

export async function cashFlowReport(db: Db, opts: Scope & { from: string; to: string }) {
  const [accounts, period, opening, closing] = await Promise.all([
    loadAccounts(db),
    sumsByAccount(db, opts),
    sumsByAccount(db, { ...opts, from: undefined, to: addDaysToKey(opts.from, -1) }),
    sumsByAccount(db, { ...opts, from: undefined }),
  ]);
  const info = asInfo(accounts);
  return buildCashFlow(info, period, cashBalance(info, opening), cashBalance(info, closing));
}

export async function trialBalanceReport(db: Db, opts: Scope & { asOf: string }) {
  const [accounts, sums] = await Promise.all([loadAccounts(db), sumsByAccount(db, { ...opts, to: opts.asOf })]);
  const rows = accounts
    .filter((a) => sums.has(a.id))
    .map((a) => {
      const s = sums.get(a.id)!;
      const balance = s.debit - s.credit;
      return { ...a, debit: balance > 0 ? balance : 0, credit: balance < 0 ? -balance : 0 };
    })
    .filter((r) => r.debit !== 0 || r.credit !== 0);
  return {
    rows,
    totalDebit: rows.reduce((s, r) => s + r.debit, 0),
    totalCredit: rows.reduce((s, r) => s + r.credit, 0),
  };
}

/** Balances (natural direction) for every account through `asOf` — Chart of Accounts page. */
export async function accountBalances(db: Db, opts: Scope & { asOf: string }) {
  const [accounts, sums] = await Promise.all([loadAccounts(db), sumsByAccount(db, { ...opts, to: opts.asOf })]);
  return accounts.map((a) => ({ ...a, balance: naturalBalance(a.normalBalance, sums.get(a.id) ?? { debit: 0, credit: 0 }) }));
}

// ── Dashboard series ────────────────────────────────────────────────────────────

export interface MonthPoint {
  month: string; // YYYY-MM
  revenue: number;
  expenses: number;
  netIncome: number;
}

/** Revenue vs expenses per month for the `months` months ending with `endMonth` (YYYY-MM). */
export async function monthlyTrend(db: Db, opts: Scope & { endMonth: string; months: number }): Promise<MonthPoint[]> {
  const firstMonth = addMonthsToKey(`${opts.endMonth}-01`, -(opts.months - 1));
  const lastDay = addDaysToKey(addMonthsToKey(`${opts.endMonth}-01`, 1), -1);
  const branchClause = opts.branchIds ? Prisma.sql`and branch_id = any(${opts.branchIds}::uuid[])` : Prisma.empty;

  // v_ledger_lines is security_invoker, so RLS on journal tables applies inside withRLS().
  const rows = await db.$queryRaw<{ month: string; type: string; amount: { toString(): string } }[]>(Prisma.sql`
    select to_char(entry_date, 'YYYY-MM') as month, account_type::text as type, sum(credit - debit) as amount
      from v_ledger_lines
     where entry_date between ${dateFromKey(firstMonth)}::date and ${dateFromKey(lastDay)}::date
       and account_type in ('REVENUE', 'EXPENSE')
       ${branchClause}
     group by 1, 2`);

  const points: MonthPoint[] = [];
  for (let i = 0; i < opts.months; i++) {
    const month = addMonthsToKey(firstMonth, i).slice(0, 7);
    const revenue = toRupiah(rows.find((r) => r.month === month && r.type === "REVENUE")?.amount);
    const expenses = -toRupiah(rows.find((r) => r.month === month && r.type === "EXPENSE")?.amount);
    points.push({ month, revenue, expenses, netIncome: revenue - expenses });
  }
  return points;
}

/** Outstanding receivables by days past due, from the invoices themselves. */
export async function arAging(db: Db, opts: Scope & { today: string }) {
  const invoices = await db.invoice.findMany({
    where: {
      status: { in: ["PENDING", "PARTIALLY_PAID", "OVERDUE"] },
      ...(opts.branchIds ? { branchId: { in: opts.branchIds } } : {}),
    },
    select: { dueDate: true, total: true, amountPaid: true, creditedAmount: true },
  });
  const buckets = [
    { key: "current", label: "Not yet due", amount: 0, count: 0 },
    { key: "1-30", label: "1–30 days", amount: 0, count: 0 },
    { key: "31-60", label: "31–60 days", amount: 0, count: 0 },
    { key: "61-90", label: "61–90 days", amount: 0, count: 0 },
    { key: "90+", label: "Over 90 days", amount: 0, count: 0 },
  ];
  const today = Date.parse(`${opts.today}T00:00:00Z`);
  for (const inv of invoices) {
    const outstanding = toRupiah(inv.total) - toRupiah(inv.amountPaid) - toRupiah(inv.creditedAmount);
    if (outstanding <= 0) continue;
    const days = Math.floor((today - Date.parse(`${dateKeyOfDateColumn(inv.dueDate)}T00:00:00Z`)) / 86_400_000);
    const b = days <= 0 ? buckets[0]! : days <= 30 ? buckets[1]! : days <= 60 ? buckets[2]! : days <= 90 ? buckets[3]! : buckets[4]!;
    b.amount += outstanding;
    b.count += 1;
  }
  return buckets;
}

// ── General ledger ──────────────────────────────────────────────────────────────

export async function generalLedger(db: Db, opts: Scope & { accountId: string; from: string; to: string }) {
  const [account, opening, lines] = await Promise.all([
    db.account.findUnique({ where: { id: opts.accountId }, select: { id: true, code: true, name: true, normalBalance: true } }),
    sumsByAccount(db, { ...opts, from: undefined, to: addDaysToKey(opts.from, -1) }),
    db.journalLine.findMany({
      where: {
        accountId: opts.accountId,
        ...(opts.branchIds ? { branchId: { in: opts.branchIds } } : {}),
        journalEntry: {
          status: { in: ["POSTED", "REVERSED"] },
          entryDate: { gte: dateFromKey(opts.from), lte: dateFromKey(opts.to) },
        },
      },
      orderBy: [{ journalEntry: { entryDate: "asc" } }, { journalEntry: { number: "asc" } }, { lineNo: "asc" }],
      take: 2000,
      select: {
        id: true,
        debit: true,
        credit: true,
        memo: true,
        branch: { select: { code: true } },
        journalEntry: { select: { id: true, number: true, entryDate: true, description: true, sourceType: true } },
      },
    }),
  ]);
  if (!account) return null;

  const openingBalance = naturalBalance(account.normalBalance, opening.get(account.id) ?? { debit: 0, credit: 0 });
  let running = openingBalance;
  const rows = lines.map((l) => {
    const debit = toRupiah(l.debit);
    const credit = toRupiah(l.credit);
    running += naturalBalance(account.normalBalance, { debit, credit });
    return { ...l, debit, credit, balance: running };
  });
  return { account, openingBalance, closingBalance: running, rows, truncated: lines.length === 2000 };
}
