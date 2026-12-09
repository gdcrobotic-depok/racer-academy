import { describe, expect, it } from "vitest";
import {
  billingDayFor,
  billingPeriod,
  computeTotals,
  lineAmount,
  percentOf,
  reminderSchedule,
  statusForBalance,
} from "@/lib/services/billing/invoice-math";
import { addMonthsToKey } from "@/lib/utils/dates";

describe("addMonthsToKey", () => {
  it("clamps to the end of shorter months", () => {
    expect(addMonthsToKey("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonthsToKey("2028-01-31", 1)).toBe("2028-02-29"); // leap year
  });

  it("uses the anchor day so monthly billing does not drift", () => {
    expect(addMonthsToKey("2026-02-28", 1, 28)).toBe("2026-03-28");
    expect(addMonthsToKey("2026-11-15", 3)).toBe("2027-02-15");
  });
});

describe("totals", () => {
  const lines = [
    { quantity: 1, unitPrice: 550_000, discount: 55_000 },
    { quantity: 1, unitPrice: 250_000, discount: 0 },
  ];

  it("matches the DB invariant total = subtotal − discount + tax", () => {
    expect(computeTotals(lines)).toEqual({ subtotal: 800_000, discountTotal: 55_000, taxTotal: 0, total: 745_000 });
    const taxed = computeTotals(lines, 0.11);
    expect(taxed.taxTotal).toBe(81_950);
    expect(taxed.total).toBe(taxed.subtotal - taxed.discountTotal + taxed.taxTotal);
  });

  it("rejects a discount larger than the line", () => {
    expect(() => lineAmount({ quantity: 1, unitPrice: 100, discount: 101 })).toThrow(RangeError);
  });

  it("rounds percentages to whole rupiah", () => {
    expect(percentOf(550_000, 10)).toBe(55_000);
    expect(percentOf(333_333, 15)).toBe(50_000);
  });
});

describe("statusForBalance", () => {
  const base = { total: 500_000, dueDateKey: "2026-11-10" };
  it("covers paid, partial, pending and overdue", () => {
    expect(statusForBalance({ ...base, amountPaid: 500_000, todayKey: "2026-12-01" })).toBe("PAID");
    expect(statusForBalance({ ...base, amountPaid: 200_000, todayKey: "2026-11-05" })).toBe("PARTIALLY_PAID");
    expect(statusForBalance({ ...base, amountPaid: 0, todayKey: "2026-11-10" })).toBe("PENDING");
    expect(statusForBalance({ ...base, amountPaid: 200_000, todayKey: "2026-11-11" })).toBe("OVERDUE");
  });
});

describe("billingPeriod", () => {
  it("monthly: one calendar month, recurring on the billing day", () => {
    expect(billingPeriod({ cycle: "MONTHLY", periodStart: "2026-11-07", billingDay: 7 })).toEqual({
      periodStart: "2026-11-07",
      periodEnd: "2026-12-06",
      nextBillingDate: "2026-12-07",
    });
  });

  it("term: N months", () => {
    expect(billingPeriod({ cycle: "TERM", periodStart: "2026-11-01", billingDay: 1, termMonths: 3 }).nextBillingDate).toBe("2027-02-01");
  });

  it("stops at the class end date", () => {
    expect(billingPeriod({ cycle: "MONTHLY", periodStart: "2027-01-07", billingDay: 7, endDate: "2027-01-31" })).toEqual({
      periodStart: "2027-01-07",
      periodEnd: "2027-01-31",
      nextBillingDate: null,
    });
  });

  it("packages and one-time charges bill once", () => {
    expect(billingPeriod({ cycle: "PACKAGE", periodStart: "2026-11-01", billingDay: 1 }).nextBillingDate).toBeNull();
    expect(billingPeriod({ cycle: "ONE_TIME", periodStart: "2026-11-01", billingDay: 1 }).nextBillingDate).toBeNull();
  });

  it("caps the billing day at 28", () => {
    expect(billingDayFor("2026-10-31")).toBe(28);
    expect(billingDayFor("2026-10-05")).toBe(5);
  });
});

describe("reminderSchedule", () => {
  it("plans H-3, H-0, H+3, H+7 and drops past steps", () => {
    expect(reminderSchedule("2026-11-10", "2026-11-01").map((s) => `${s.key}@${s.dateKey}`)).toEqual([
      "due-3@2026-11-07",
      "due-0@2026-11-10",
      "due+3@2026-11-13",
      "due+7@2026-11-17",
    ]);
    expect(reminderSchedule("2026-11-10", "2026-11-12").map((s) => s.key)).toEqual(["due+3", "due+7"]);
  });
});
