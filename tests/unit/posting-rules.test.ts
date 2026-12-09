import { describe, expect, it } from "vitest";
import {
  assertBalanced,
  earnedToDate,
  expenseAccrualPosting,
  expensePaymentPosting,
  gatewayPayoutPosting,
  invoicePosting,
  paymentPosting,
  recognitionPosting,
  refundPosting,
  reverseLines,
  type LineSpec,
} from "@/lib/services/accounting/posting-rules";

const key = (l: LineSpec) => ("systemKey" in l.account ? l.account.systemKey : `id:${l.account.accountId}`);
const side = (lines: LineSpec[]) => Object.fromEntries(lines.map((l) => [`${key(l)}:${l.debit ? "D" : "C"}`, l.debit || l.credit]));

describe("invoice posting", () => {
  const monthly = [
    { type: "TUITION" as const, gross: 550_000, discount: 55_000, amount: 495_000, revenueAccountId: null, cost: 0 },
    { type: "REGISTRATION" as const, gross: 250_000, discount: 0, amount: 250_000, revenueAccountId: null, cost: 0 },
  ];

  it("monthly tuition: A/R against revenue, discount as contra-revenue", () => {
    const lines = invoicePosting({ items: monthly, taxTotal: 0, tuitionMode: "MONTHLY" });
    assertBalanced(lines);
    expect(side(lines)).toEqual({
      "AR_TUITION:D": 745_000,
      "REV_TUITION_MONTHLY:C": 550_000,
      "REV_DISCOUNTS:D": 55_000,
      "REV_REGISTRATION:C": 250_000,
    });
  });

  it("term tuition goes to deferred revenue (net of discount)", () => {
    const lines = invoicePosting({ items: monthly, taxTotal: 0, tuitionMode: "TERM" });
    assertBalanced(lines);
    expect(side(lines)["DEFERRED_TUITION:C"]).toBe(495_000);
    expect(side(lines)["REV_TUITION_MONTHLY:C"]).toBeUndefined();
  });

  it("kit sale books COGS when the cost is known, and tax to tax payable", () => {
    const lines = invoicePosting({
      items: [{ type: "KIT_SALE", gross: 6_000_000, discount: 0, amount: 6_000_000, revenueAccountId: null, cost: 4_200_000 }],
      taxTotal: 660_000,
      tuitionMode: "OTHER",
    });
    assertBalanced(lines);
    expect(side(lines)).toMatchObject({
      "AR_TUITION:D": 6_660_000,
      "REV_KIT_SALES:C": 6_000_000,
      "COGS_KITS:D": 4_200_000,
      "INVENTORY_KITS:C": 4_200_000,
      "TAX_PAYABLE:C": 660_000,
    });
  });

  it("manual-invoice tuition: 1 juta and above → term package, below → monthly", () => {
    const tuition = (amount: number) => ({ type: "TUITION" as const, gross: amount, discount: 0, amount, revenueAccountId: null, cost: 0 });
    const lines = invoicePosting({
      items: [tuition(1_600_000), tuition(1_000_000), tuition(999_999), tuition(570_000)],
      taxTotal: 0,
      tuitionMode: "OTHER",
    });
    assertBalanced(lines);
    expect(side(lines)).toEqual({
      "AR_TUITION:D": 4_169_999,
      "REV_TUITION_TERM:C": 2_600_000,
      "REV_TUITION_MONTHLY:C": 1_569_999,
    });
  });

  it("respects an explicit revenue account on the line", () => {
    const lines = invoicePosting({
      items: [{ type: "OTHER", gross: 100_000, discount: 0, amount: 100_000, revenueAccountId: "acc-1", cost: 0 }],
      taxTotal: 0,
      tuitionMode: "OTHER",
    });
    expect(side(lines)["id:acc-1:C"]).toBe(100_000);
  });
});

describe("payment posting", () => {
  it("gateway receipt with fee → clearing, A/R and MDR", () => {
    const lines = paymentPosting({ provider: "MIDTRANS", method: "QRIS", amount: 500_000, overpaid: 0, fee: 3_500 });
    assertBalanced(lines);
    expect(side(lines)).toEqual({
      "GATEWAY_CLEARING:D": 500_000,
      "AR_TUITION:C": 500_000,
      "EXP_GATEWAY_FEES:D": 3_500,
      "GATEWAY_CLEARING:C": 3_500,
    });
  });

  it("manual cash/transfer hit cash and bank", () => {
    expect(side(paymentPosting({ provider: "MANUAL", method: "CASH", amount: 1, overpaid: 0, fee: 0 }))["CASH_ON_HAND:D"]).toBe(1);
    expect(side(paymentPosting({ provider: "MANUAL", method: "BANK_TRANSFER", amount: 1, overpaid: 0, fee: 0 }))["BANK_OPERATING:D"]).toBe(1);
  });

  it("overpayment goes to customer credit, and the refund mirrors the receipt", () => {
    const receipt = paymentPosting({ provider: "XENDIT", method: "VIRTUAL_ACCOUNT", amount: 500_000, overpaid: 200_000, fee: 0 });
    assertBalanced(receipt);
    expect(side(receipt)).toEqual({ "GATEWAY_CLEARING:D": 500_000, "AR_TUITION:C": 300_000, "CUSTOMER_CREDIT:C": 200_000 });

    const refund = refundPosting({ provider: "XENDIT", method: "VIRTUAL_ACCOUNT", amount: 500_000, overpaid: 200_000 });
    assertBalanced(refund);
    expect(side(refund)).toEqual({ "AR_TUITION:D": 300_000, "CUSTOMER_CREDIT:D": 200_000, "GATEWAY_CLEARING:C": 500_000 });
  });
});

describe("expenses, payouts, reversals", () => {
  it("accrual then payment clears A/P", () => {
    const accrual = expenseAccrualPosting({ categoryAccountId: "rent", amount: 10_000_000, tax: 1_100_000 });
    const payment = expensePaymentPosting({ paymentAccountId: "bank", total: 11_100_000 });
    assertBalanced(accrual);
    assertBalanced(payment);
    expect(side(accrual)["AP:C"]).toBe(side(payment)["AP:D"]);
  });

  it("gateway payout: bank net + fee = clearing gross", () => {
    const lines = gatewayPayoutPosting({ gross: 1_000_000, fee: 7_000, bankAccountId: "bank" });
    assertBalanced(lines);
    expect(side(lines)).toEqual({ "id:bank:D": 993_000, "EXP_GATEWAY_FEES:D": 7_000, "GATEWAY_CLEARING:C": 1_000_000 });
  });

  it("reversal swaps sides and stays balanced", () => {
    const lines = reverseLines(paymentPosting({ provider: "MOCK", method: "QRIS", amount: 10, overpaid: 0, fee: 0 }));
    assertBalanced(lines);
    expect(side(lines)).toEqual({ "GATEWAY_CLEARING:C": 10, "AR_TUITION:D": 10 });
  });

  it("rejects unbalanced or single-line journals", () => {
    expect(() => assertBalanced([{ account: { systemKey: "AP" }, debit: 1, credit: 0 }])).toThrow();
  });
});

describe("revenue recognition", () => {
  it("is straight-line by day and capped", () => {
    // 2026-11-01 … 2027-01-31 = 92 days; Nov has 30.
    expect(earnedToDate(920_000, "2026-11-01", "2027-01-31", "2026-10-31")).toBe(0);
    expect(earnedToDate(920_000, "2026-11-01", "2027-01-31", "2026-11-30")).toBe(300_000);
    expect(earnedToDate(920_000, "2026-11-01", "2027-01-31", "2027-03-31")).toBe(920_000);
  });

  it("posts deferred → term revenue, and negative deltas the other way", () => {
    expect(side(recognitionPosting(300_000))).toEqual({ "DEFERRED_TUITION:D": 300_000, "REV_TUITION_TERM:C": 300_000 });
    expect(side(recognitionPosting(-5))).toEqual({ "REV_TUITION_TERM:D": 5, "DEFERRED_TUITION:C": 5 });
    expect(recognitionPosting(0)).toEqual([]);
  });
});
