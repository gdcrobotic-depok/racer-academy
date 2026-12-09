import { describe, expect, it } from "vitest";
import { assertBalanced, schoolInvoicePosting, schoolPaymentPosting, type LineSpec } from "@/lib/services/accounting/posting-rules";
import {
  addMonths,
  contractMonths,
  contractValue,
  countSessions,
  funnel,
  instalmentPlan,
  monthEnd,
  monthlyCharge,
  pipelineSummary,
  schoolInvoiceStatus,
  taxOf,
} from "@/lib/services/schools/school-math";

const key = (l: LineSpec) => ("systemKey" in l.account ? l.account.systemKey : `id:${l.account.accountId}`);
const side = (lines: LineSpec[]) => Object.fromEntries(lines.map((l) => [`${key(l)}:${l.debit ? "D" : "C"}`, l.debit || l.credit]));

describe("calendar helpers", () => {
  it("month ends and month arithmetic", () => {
    expect(monthEnd("2026-02-10")).toBe("2026-02-28");
    expect(monthEnd("2028-02-01")).toBe("2028-02-29");
    expect(addMonths("2026-11-28", 2)).toBe("2027-01-01");
    expect(addMonths("2026-03-15", -3)).toBe("2025-12-01");
  });

  it("splits a contract into months with partial first/last months", () => {
    const m = contractMonths("2026-07-15", "2026-09-10");
    expect(m.map((x) => x.periodKey)).toEqual(["2026-07", "2026-08", "2026-09"]);
    expect(m[0]).toMatchObject({ periodStart: "2026-07-15", periodEnd: "2026-07-31", daysCovered: 17, daysInMonth: 31 });
    expect(m[1]!.fraction).toBe(1);
    expect(m[2]).toMatchObject({ periodStart: "2026-09-01", periodEnd: "2026-09-10", daysCovered: 10 });
  });

  it("counts weekly sessions in a term", () => {
    // 2026-07-13 is a Monday; 4 weeks of Mon + Fri.
    expect(countSessions("2026-07-13", "2026-08-09", [1, 5])).toBe(8);
    expect(countSessions("2026-07-13", "2026-07-13", [1])).toBe(1);
    expect(countSessions("2026-07-14", "2026-07-19", [1])).toBe(0);
    expect(countSessions("2026-07-13", "2026-08-09", [])).toBe(0);
  });
});

describe("per-student monthly billing", () => {
  it("bills the roster or the minimum, whichever is larger", () => {
    expect(monthlyCharge({ activeStudents: 22, minStudents: 15, pricePerStudent: 150_000, fraction: 1 })).toEqual({ billedStudents: 22, amount: 3_300_000 });
    expect(monthlyCharge({ activeStudents: 9, minStudents: 15, pricePerStudent: 150_000, fraction: 1 })).toEqual({ billedStudents: 15, amount: 2_250_000 });
  });

  it("prorates partial months", () => {
    expect(monthlyCharge({ activeStudents: 20, minStudents: 0, pricePerStudent: 150_000, fraction: 17 / 31 }).amount).toBe(1_645_161);
  });

  it("contract value sums the months", () => {
    expect(contractValue({ pricingModel: "PER_STUDENT_MONTHLY", startKey: "2026-07-01", endKey: "2026-12-31", pricePerStudent: 100_000, flatFee: 0, students: 20, minStudents: 0 })).toBe(12_000_000);
    expect(contractValue({ pricingModel: "FLAT_PER_TERM", startKey: "2026-07-01", endKey: "2026-12-31", pricePerStudent: 0, flatFee: 36_000_000, students: 0, minStudents: 0 })).toBe(36_000_000);
  });
});

describe("flat-fee instalments", () => {
  it("spreads instalments over the term and keeps the total exact", () => {
    const plan = instalmentPlan({ startKey: "2026-07-15", endKey: "2026-12-20", flatFee: 10_000_000, count: 3 });
    expect(plan.map((p) => p.issueDate)).toEqual(["2026-07-15", "2026-09-01", "2026-11-01"]);
    expect(plan.map((p) => p.amount)).toEqual([3_333_333, 3_333_333, 3_333_334]);
    expect(plan.reduce((s, p) => s + p.amount, 0)).toBe(10_000_000);
    expect(plan.at(-1)!.periodEnd).toBe("2026-12-20");
  });

  it("never plans more instalments than months", () => {
    expect(instalmentPlan({ startKey: "2026-07-01", endKey: "2026-08-31", flatFee: 5_000_000, count: 6 })).toHaveLength(2);
    expect(instalmentPlan({ startKey: "2026-07-01", endKey: "2026-12-31", flatFee: 5_000_000, count: 1 })).toEqual([
      { periodKey: "I1", number: 1, issueDate: "2026-07-01", periodStart: "2026-07-01", periodEnd: "2026-12-31", amount: 5_000_000 },
    ]);
  });
});

describe("tax, status and GL", () => {
  it("PPN rounding and status", () => {
    expect(taxOf(3_300_000, 11)).toBe(363_000);
    expect(taxOf(1_645_161, 11)).toBe(180_968);
    expect(schoolInvoiceStatus(1_000, 0)).toBe("OPEN");
    expect(schoolInvoiceStatus(1_000, 980)).toBe("PARTIALLY_PAID");
    expect(schoolInvoiceStatus(1_000, 1_000)).toBe("PAID");
  });

  it("invoice: A/R schools against extracurricular revenue + PPN keluaran", () => {
    const lines = schoolInvoicePosting({ subtotal: 3_300_000, tax: 363_000 });
    assertBalanced(lines);
    expect(side(lines)).toEqual({ "AR_SCHOOLS:D": 3_663_000, "REV_EXTRACURRICULAR:C": 3_300_000, "TAX_PAYABLE:C": 363_000 });
    expect(schoolInvoicePosting({ subtotal: 100, tax: 0 })).toHaveLength(2);
  });

  it("payment: bank + PPh 23 withheld clear A/R schools", () => {
    const lines = schoolPaymentPosting({ depositAccountId: "bca", amount: 3_234_000, withholding: 66_000 });
    assertBalanced(lines);
    expect(side(lines)).toEqual({ "id:bca:D": 3_234_000, "TAX_PREPAID:D": 66_000, "AR_SCHOOLS:C": 3_300_000 });
  });
});

describe("pipeline", () => {
  it("weights open deals by stage and computes the win rate", () => {
    const s = pipelineSummary([
      { stage: "NEW", expectedValue: 10_000_000 },
      { stage: "PROPOSAL", expectedValue: 20_000_000 },
      { stage: "WON", expectedValue: 30_000_000 },
      { stage: "LOST", expectedValue: 5_000_000 },
      { stage: "LOST", expectedValue: 5_000_000 },
    ]);
    expect(s.openCount).toBe(2);
    expect(s.openValue).toBe(30_000_000);
    expect(s.weightedValue).toBe(1_000_000 + 12_000_000);
    expect(s.winRate).toBeCloseTo(1 / 3);
    expect(pipelineSummary([]).winRate).toBeNull();
  });

  it("funnel counts deals that reached each step", () => {
    expect(
      funnel([
        { stage: "NEW", reachedDemo: false },
        { stage: "DEMO_DONE", reachedDemo: true },
        { stage: "LOST", reachedDemo: true },
        { stage: "WON", reachedDemo: true },
      ]).map((f) => f.count),
    ).toEqual([4, 3, 1, 1]);
  });
});
