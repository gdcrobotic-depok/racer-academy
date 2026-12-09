import { describe, expect, it } from "vitest";
import {
  buildBalanceSheet,
  buildCashFlow,
  buildProfitAndLoss,
  cashBalance,
  naturalBalance,
  type AccountInfo,
  type Sums,
} from "@/lib/services/accounting/report-math";

const A = (id: string, type: AccountInfo["type"], subtype: AccountInfo["subtype"], cashFlowCategory: AccountInfo["cashFlowCategory"] = null): AccountInfo => ({
  id,
  code: id,
  name: id,
  type,
  subtype,
  cashFlowCategory,
});

const accounts: AccountInfo[] = [
  A("bank", "ASSET", "CURRENT_ASSET", "CASH_EQUIVALENT"),
  A("ar", "ASSET", "CURRENT_ASSET", "OPERATING"),
  A("equipment", "ASSET", "FIXED_ASSET", "INVESTING"),
  A("ap", "LIABILITY", "CURRENT_LIABILITY", "OPERATING"),
  A("capital", "EQUITY", "EQUITY", "FINANCING"),
  A("tuition", "REVENUE", "OPERATING_REVENUE"),
  A("discounts", "REVENUE", "CONTRA_REVENUE"),
  A("salaries", "EXPENSE", "COST_OF_SERVICE"),
  A("rent", "EXPENSE", "OPERATING_EXPENSE"),
];

/** Builds sums from balanced journal entries: [debitAccount, creditAccount, amount]. */
function post(entries: [string, string, number][]): Sums {
  const sums: Sums = new Map();
  for (const [dr, cr, amount] of entries) {
    const d = sums.get(dr) ?? { debit: 0, credit: 0 };
    d.debit += amount;
    sums.set(dr, d);
    const c = sums.get(cr) ?? { debit: 0, credit: 0 };
    c.credit += amount;
    sums.set(cr, c);
  }
  return sums;
}

const month: [string, string, number][] = [
  ["bank", "capital", 50_000_000], // owner invests
  ["equipment", "bank", 20_000_000], // buys kits
  ["ar", "tuition", 12_000_000], // invoices
  ["discounts", "ar", 1_000_000], // discount
  ["bank", "ar", 8_000_000], // collections
  ["salaries", "bank", 4_000_000],
  ["rent", "ap", 3_000_000], // rent accrued, unpaid
];

describe("profit & loss", () => {
  it("computes net revenue, gross profit and net income", () => {
    const pl = buildProfitAndLoss(accounts, post(month));
    expect(pl.netRevenue).toBe(11_000_000);
    expect(pl.grossProfit).toBe(7_000_000);
    expect(pl.operatingIncome).toBe(4_000_000);
    expect(pl.netIncome).toBe(4_000_000);
  });
});

describe("balance sheet", () => {
  it("balances, with unclosed earnings in equity", () => {
    const bs = buildBalanceSheet(accounts, post(month));
    expect(bs.assets.total).toBe(57_000_000); // bank 34M + AR 3M + equipment 20M
    expect(bs.liabilities.total).toBe(3_000_000);
    expect(bs.unclosedEarnings).toBe(4_000_000);
    expect(bs.difference).toBe(0);
  });
});

describe("cash flow", () => {
  it("indirect method reconciles to the cash accounts", () => {
    const sums = post(month);
    const cf = buildCashFlow(accounts, sums, 0, cashBalance(accounts, sums));
    expect(cf.netIncome).toBe(4_000_000);
    // ΔAR −3M, ΔAP +3M → working capital 0
    expect(cf.operating.total).toBe(0);
    expect(cf.operatingTotal).toBe(4_000_000);
    expect(cf.investing.total).toBe(-20_000_000);
    expect(cf.financing.total).toBe(50_000_000);
    expect(cf.netChange).toBe(34_000_000);
    expect(cf.closingCash).toBe(34_000_000);
    expect(cf.reconciliationDifference).toBe(0);
  });
});

describe("naturalBalance", () => {
  it("follows the account's normal side", () => {
    expect(naturalBalance("DEBIT", { debit: 10, credit: 3 })).toBe(7);
    expect(naturalBalance("CREDIT", { debit: 10, credit: 3 })).toBe(-7);
  });
});
