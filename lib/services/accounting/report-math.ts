/**
 * Financial statements from per-account debit/credit sums. Pure — unit tested.
 * Convention: "credit − debit" is positive for income/liabilities/equity, so
 *   net income          = Σ_income-accounts (credit − debit)
 *   Δ cash (indirect)   = net income + Σ_non-cash balance-sheet accounts (credit − debit)
 * which equals Σ_cash-accounts (debit − credit) because every entry balances.
 */
import type { AccountSubtypeValue, AccountTypeValue } from "@/lib/constants/finance";

export interface AccountInfo {
  id: string;
  code: string;
  name: string;
  type: AccountTypeValue;
  subtype: AccountSubtypeValue;
  cashFlowCategory: "CASH_EQUIVALENT" | "OPERATING" | "INVESTING" | "FINANCING" | null;
}

export type Sums = Map<string, { debit: number; credit: number }>;

export interface StatementLine {
  accountId: string;
  code: string;
  name: string;
  amount: number;
}

export interface Section {
  key: string;
  label: string;
  lines: StatementLine[];
  total: number;
}

const isIncome = (a: AccountInfo) => a.type === "REVENUE" || a.type === "EXPENSE";
const net = (sums: Sums, id: string) => {
  const s = sums.get(id);
  return s ? s.credit - s.debit : 0;
};

function section(key: string, label: string, accounts: AccountInfo[], sums: Sums, sign: 1 | -1): Section {
  const lines = accounts
    .map((a) => ({ accountId: a.id, code: a.code, name: a.name, amount: sign * net(sums, a.id) }))
    .filter((l) => l.amount !== 0)
    .sort((x, y) => x.code.localeCompare(y.code));
  return { key, label, lines, total: lines.reduce((s, l) => s + l.amount, 0) };
}

const bySubtype = (accounts: AccountInfo[], ...subtypes: AccountSubtypeValue[]) =>
  accounts.filter((a) => subtypes.includes(a.subtype));

// ── Profit & loss ───────────────────────────────────────────────────────────────

export function buildProfitAndLoss(accounts: AccountInfo[], sums: Sums) {
  const revenue = section("revenue", "Revenue", bySubtype(accounts, "OPERATING_REVENUE"), sums, 1);
  const discounts = section("discounts", "Discounts", bySubtype(accounts, "CONTRA_REVENUE"), sums, 1);
  const costOfService = section("cos", "Cost of service", bySubtype(accounts, "COST_OF_SERVICE"), sums, -1);
  const operatingExpenses = section("opex", "Operating expenses", bySubtype(accounts, "OPERATING_EXPENSE"), sums, -1);
  const otherIncome = section("otherIncome", "Other income", bySubtype(accounts, "OTHER_INCOME"), sums, 1);
  const otherExpenses = section("otherExpense", "Other expenses", bySubtype(accounts, "OTHER_EXPENSE"), sums, -1);

  const netRevenue = revenue.total + discounts.total;
  const grossProfit = netRevenue - costOfService.total;
  const operatingIncome = grossProfit - operatingExpenses.total;
  const netIncome = operatingIncome + otherIncome.total - otherExpenses.total;

  return {
    sections: { revenue, discounts, costOfService, operatingExpenses, otherIncome, otherExpenses },
    netRevenue,
    grossProfit,
    operatingIncome,
    netIncome,
    grossMargin: netRevenue ? grossProfit / netRevenue : null,
  };
}

// ── Multi-column P&L (compare / monthly / per branch) ───────────────────────────

export interface PnlColumn {
  key: string;
  label: string;
  format: "idr" | "percent";
}

export interface PnlRow {
  kind: "section" | "line" | "subtotal" | "total" | "grand";
  label: string;
  accountId?: string;
  code?: string;
  /** One value per column; null = not applicable (e.g. % change from zero). */
  values: (number | null)[];
}

export interface PnlTable {
  columns: PnlColumn[];
  rows: PnlRow[];
}

const SECTION_ORDER = [
  ["revenue", false],
  ["discounts", true],
  ["costOfService", false],
  ["operatingExpenses", false],
  ["otherIncome", true],
  ["otherExpenses", true],
] as const;

/** One P&L per column, merged row-by-row by account. Optional sections hide when empty everywhere. */
export function buildPnlTable(accounts: AccountInfo[], columns: { key: string; label: string; sums: Sums }[]): PnlTable {
  const reports = columns.map((c) => buildProfitAndLoss(accounts, c.sums));
  const rows: PnlRow[] = [];
  const totalsAfter: Partial<Record<(typeof SECTION_ORDER)[number][0], { label: string; pick: (r: ReturnType<typeof buildProfitAndLoss>) => number; kind: PnlRow["kind"] }>> = {
    discounts: { label: "Net revenue", pick: (r) => r.netRevenue, kind: "total" },
    costOfService: { label: "Gross profit", pick: (r) => r.grossProfit, kind: "total" },
    operatingExpenses: { label: "Operating income", pick: (r) => r.operatingIncome, kind: "total" },
  };

  for (const [key, optional] of SECTION_ORDER) {
    const sections = reports.map((r) => r.sections[key]);
    const accountIds = [...new Set(sections.flatMap((s) => s.lines.map((l) => l.accountId)))];
    if (!(optional && accountIds.length === 0)) {
      const label = sections[0]?.label ?? key;
      rows.push({ kind: "section", label, values: columns.map(() => null) });
      const lines = accountIds
        .map((id) => {
          const ref = sections.flatMap((s) => s.lines).find((l) => l.accountId === id)!;
          return {
            kind: "line" as const,
            label: ref.name,
            accountId: id,
            code: ref.code,
            values: sections.map((s) => s.lines.find((l) => l.accountId === id)?.amount ?? 0),
          };
        })
        .sort((a, b) => a.code.localeCompare(b.code));
      rows.push(...lines);
      rows.push({ kind: "subtotal", label: `Total ${label.toLowerCase()}`, values: sections.map((s) => s.total) });
    }
    const after = totalsAfter[key];
    if (after) rows.push({ kind: after.kind, label: after.label, values: reports.map(after.pick) });
  }
  rows.push({ kind: "grand", label: "Net income", values: reports.map((r) => r.netIncome) });

  return { columns: columns.map((c) => ({ key: c.key, label: c.label, format: "idr" })), rows };
}

/** Adds "Change" and "%" columns comparing column `a` with column `b` (a − b). */
export function withChangeColumns(table: PnlTable, a = 0, b = 1): PnlTable {
  return {
    columns: [...table.columns, { key: "change", label: "Change", format: "idr" }, { key: "pct", label: "%", format: "percent" }],
    rows: table.rows.map((r) => {
      if (r.kind === "section") return { ...r, values: [...r.values, null, null] };
      const x = r.values[a] ?? 0;
      const y = r.values[b] ?? 0;
      return { ...r, values: [...r.values, x - y, y === 0 ? null : (x - y) / Math.abs(y)] };
    }),
  };
}

/** Adds a "Total" column summing the given columns (monthly / per-branch views). */
export function withTotalColumn(table: PnlTable, label = "Total"): PnlTable {
  return {
    columns: [...table.columns, { key: "total", label, format: "idr" }],
    rows: table.rows.map((r) => ({
      ...r,
      values: [...r.values, r.kind === "section" ? null : r.values.reduce<number>((s, v) => s + (v ?? 0), 0)],
    })),
  };
}

export function netIncomeOf(accounts: AccountInfo[], sums: Sums): number {
  return accounts.filter(isIncome).reduce((s, a) => s + net(sums, a.id), 0);
}

// ── Balance sheet ───────────────────────────────────────────────────────────────

export function buildBalanceSheet(accounts: AccountInfo[], cumulative: Sums) {
  const assets = section("assets", "Assets", accounts.filter((a) => a.type === "ASSET"), cumulative, -1);
  const liabilities = section("liabilities", "Liabilities", accounts.filter((a) => a.type === "LIABILITY"), cumulative, 1);
  const equity = section("equity", "Equity", accounts.filter((a) => a.type === "EQUITY"), cumulative, 1);
  // No year-end closing entries: unclosed profit is shown as its own equity line.
  const unclosedEarnings = netIncomeOf(accounts, cumulative);
  const totalEquity = equity.total + unclosedEarnings;
  return {
    assets,
    liabilities,
    equity,
    unclosedEarnings,
    totalEquity,
    totalLiabilitiesAndEquity: liabilities.total + totalEquity,
    difference: assets.total - (liabilities.total + totalEquity),
  };
}

// ── Cash flow (indirect) ────────────────────────────────────────────────────────

export function buildCashFlow(accounts: AccountInfo[], periodSums: Sums, openingCash: number, closingCash: number) {
  const balanceSheet = accounts.filter((a) => !isIncome(a) && a.cashFlowCategory !== "CASH_EQUIVALENT");
  const netIncome = netIncomeOf(accounts, periodSums);

  const operating = section(
    "operating",
    "Changes in working capital",
    balanceSheet.filter((a) => a.cashFlowCategory === "OPERATING"),
    periodSums,
    1,
  );
  const investing = section("investing", "Investing activities", balanceSheet.filter((a) => a.cashFlowCategory === "INVESTING"), periodSums, 1);
  // Equity accounts without a category (retained earnings) are owner/financing movements.
  const financing = section(
    "financing",
    "Financing activities",
    balanceSheet.filter((a) => a.cashFlowCategory === "FINANCING" || a.cashFlowCategory === null),
    periodSums,
    1,
  );

  const operatingTotal = netIncome + operating.total;
  const netChange = operatingTotal + investing.total + financing.total;
  return {
    netIncome,
    operating,
    operatingTotal,
    investing,
    financing,
    netChange,
    openingCash,
    closingCash,
    /** Must be 0; non-zero means an account is mis-categorised. */
    reconciliationDifference: openingCash + netChange - closingCash,
  };
}

export function cashBalance(accounts: AccountInfo[], cumulative: Sums): number {
  return accounts.filter((a) => a.cashFlowCategory === "CASH_EQUIVALENT").reduce((s, a) => s - net(cumulative, a.id), 0);
}

/** Balance in the account's own direction: debit-normal as debit − credit, else credit − debit. */
export function naturalBalance(normalBalance: "DEBIT" | "CREDIT", s: { debit: number; credit: number }): number {
  return normalBalance === "DEBIT" ? s.debit - s.credit : s.credit - s.debit;
}
