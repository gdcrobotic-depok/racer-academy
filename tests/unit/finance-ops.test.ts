import { describe, expect, it } from "vitest";
import {
  arAdjustmentPosting,
  assertBalanced,
  bankAdjustmentPosting,
  billPaymentPosting,
  billPosting,
  cashTransferPosting,
  type LineSpec,
} from "@/lib/services/accounting/posting-rules";
import { withChangeColumns, withTotalColumn, type PnlTable } from "@/lib/services/accounting/report-math";
import { guessColumns, mapStatementRows, parseAmount, parseCsv, parseStatementDate } from "@/lib/services/accounting/statement-csv";
import {
  agingIndex,
  allocateOldestFirst,
  allocationErrors,
  buildAging,
  reconciliationSummary,
  settlementStatus,
  statementDifference,
  suggestMatches,
  withRunningBalance,
} from "@/lib/services/accounting/subledger-math";
import { outstandingOf } from "@/lib/services/billing/invoice-math";

const key = (l: LineSpec) => ("systemKey" in l.account ? l.account.systemKey : `id:${l.account.accountId}`);
const side = (lines: LineSpec[]) => Object.fromEntries(lines.map((l) => [`${key(l)}:${l.debit ? "D" : "C"}`, l.debit || l.credit]));

describe("A/P, A/R and cash posting rules", () => {
  it("bill: expense lines + PPN masukan against A/P", () => {
    const lines = billPosting({ lines: [{ accountId: "rent", amount: 5_000_000 }, { accountId: "power", amount: 800_000 }], tax: 88_000 });
    assertBalanced(lines);
    expect(side(lines)).toEqual({ "id:rent:D": 5_000_000, "id:power:D": 800_000, "TAX_PREPAID:D": 88_000, "AP:C": 5_888_000 });
  });

  it("bill without tax has no tax line", () => {
    expect(billPosting({ lines: [{ accountId: "rent", amount: 100 }], tax: 0 })).toHaveLength(2);
  });

  it("bill payment clears A/P from the bank", () => {
    expect(side(billPaymentPosting({ paymentAccountId: "bca", amount: 700 }))).toEqual({ "AP:D": 700, "id:bca:C": 700 });
  });

  it("A/R adjustments hit the right accounts", () => {
    expect(side(arAdjustmentPosting({ kind: "CREDIT_NOTE", amount: 50 }))).toEqual({ "REV_DISCOUNTS:D": 50, "AR_TUITION:C": 50 });
    expect(side(arAdjustmentPosting({ kind: "WRITE_OFF", amount: 50 }))).toEqual({ "EXP_BAD_DEBT:D": 50, "AR_TUITION:C": 50 });
    expect(side(arAdjustmentPosting({ kind: "CREDIT_APPLICATION", amount: 50 }))).toEqual({ "CUSTOMER_CREDIT:D": 50, "AR_TUITION:C": 50 });
    expect(side(arAdjustmentPosting({ kind: "CREDIT_REFUND", amount: 50, cashAccountId: "kas" }))).toEqual({ "CUSTOMER_CREDIT:D": 50, "id:kas:C": 50 });
    expect(() => arAdjustmentPosting({ kind: "CREDIT_REFUND", amount: 50 })).toThrow();
  });

  it("transfer with fee: source pays amount + fee", () => {
    const lines = cashTransferPosting({ fromAccountId: "bca", toAccountId: "petty", amount: 1_000_000, fee: 6_500 });
    assertBalanced(lines);
    expect(side(lines)).toEqual({ "id:petty:D": 1_000_000, "EXP_BANK_CHARGES:D": 6_500, "id:bca:C": 1_006_500 });
    expect(() => cashTransferPosting({ fromAccountId: "a", toAccountId: "a", amount: 1, fee: 0 })).toThrow();
  });

  it("bank adjustment follows the sign of the bank line", () => {
    expect(side(bankAdjustmentPosting({ bankAccountId: "bca", counterAccountId: "fee", amount: -15_000 }))).toEqual({ "id:fee:D": 15_000, "id:bca:C": 15_000 });
    expect(side(bankAdjustmentPosting({ bankAccountId: "bca", counterAccountId: "interest", amount: 2_100 }))).toEqual({ "id:bca:D": 2_100, "id:interest:C": 2_100 });
    expect(() => bankAdjustmentPosting({ bankAccountId: "a", counterAccountId: "b", amount: 0 })).toThrow();
  });
});

describe("aging and allocation", () => {
  it("buckets by days past due", () => {
    expect(agingIndex("2026-11-28", "2026-11-28")).toBe(0);
    expect(agingIndex("2026-11-27", "2026-11-28")).toBe(1);
    expect(agingIndex("2026-09-29", "2026-11-28")).toBe(2); // 60 days
    expect(agingIndex("2026-08-01", "2026-11-28")).toBe(4);
  });

  it("groups parties, largest first, and skips settled documents", () => {
    const aging = buildAging(
      [
        { partyId: "a", partyName: "A", documentId: "1", number: "B1", dueDate: "2026-11-01", outstanding: 100 },
        { partyId: "b", partyName: "B", documentId: "2", number: "B2", dueDate: "2026-12-10", outstanding: 500 },
        { partyId: "a", partyName: "A", documentId: "3", number: "B3", dueDate: "2026-12-01", outstanding: 50 },
        { partyId: "c", partyName: "C", documentId: "4", number: "B4", dueDate: "2026-11-01", outstanding: 0 },
      ],
      "2026-11-28",
    );
    expect(aging.parties.map((p) => p.partyId)).toEqual(["b", "a"]);
    expect(aging.parties[1].buckets).toEqual([50, 100, 0, 0, 0]);
    expect(aging.total).toBe(650);
  });

  it("allocates oldest first and reports the remainder", () => {
    const open = [
      { id: "new", dueDate: "2026-12-01", outstanding: 300 },
      { id: "old", dueDate: "2026-10-01", outstanding: 200 },
    ];
    expect(allocateOldestFirst(350, open)).toEqual({ allocations: [{ id: "old", amount: 200 }, { id: "new", amount: 150 }], unallocated: 0 });
    expect(allocateOldestFirst(600, open).unallocated).toBe(100);
  });

  it("rejects over-allocation, duplicates and mismatched totals", () => {
    const open = [{ id: "x", dueDate: "2026-10-01", outstanding: 100 }];
    expect(allocationErrors(100, [{ id: "x", amount: 100 }], open)).toEqual([]);
    expect(allocationErrors(150, [{ id: "x", amount: 150 }], open).length).toBeGreaterThan(0);
    expect(allocationErrors(100, [{ id: "y", amount: 100 }], open).length).toBeGreaterThan(0);
    expect(allocationErrors(100, [{ id: "x", amount: 50 }, { id: "x", amount: 50 }], open).some((e) => e.includes("twice"))).toBe(true);
  });

  it("settlement status and running balance", () => {
    expect(settlementStatus(100, 0)).toBe("OPEN");
    expect(settlementStatus(100, 40)).toBe("PARTIALLY_PAID");
    expect(settlementStatus(100, 100)).toBe("PAID");
    const rows = withRunningBalance([
      { date: "2026-11-10", charge: 0, credit: 30 },
      { date: "2026-11-01", charge: 100, credit: 0 },
    ]);
    expect(rows.map((r) => r.balance)).toEqual([100, 70]);
  });

  it("outstanding subtracts payments and credits", () => {
    expect(outstandingOf({ total: 500, amountPaid: 200, creditedAmount: 100 })).toBe(200);
    expect(outstandingOf({ total: 500, amountPaid: 500, creditedAmount: 100 })).toBe(0);
  });
});

describe("bank reconciliation", () => {
  it("matches the same amount at the closest date, each ledger line once", () => {
    const pairs = suggestMatches(
      [
        { id: "s1", date: "2026-11-05", amount: -100 },
        { id: "s2", date: "2026-11-06", amount: -100 },
        { id: "s3", date: "2026-11-20", amount: 999 },
      ],
      [
        { id: "g1", date: "2026-11-01", amount: -100 },
        { id: "g2", date: "2026-11-05", amount: -100 },
        { id: "g3", date: "2026-10-01", amount: 999 },
      ],
    );
    expect(pairs).toEqual([
      { statementLineId: "s1", journalLineId: "g2" },
      { statementLineId: "s2", journalLineId: "g1" },
    ]);
  });

  it("is balanced when GL = closing + items in transit and every line is matched", () => {
    const s = reconciliationSummary({ statementClosing: 1_000, glBalanceAtEnd: 1_200, unmatchedLedger: [200], unmatchedStatementLines: 0 });
    expect(s.difference).toBe(0);
    expect(s.balanced).toBe(true);
    expect(reconciliationSummary({ statementClosing: 1_000, glBalanceAtEnd: 1_200, unmatchedLedger: [200], unmatchedStatementLines: 1 }).balanced).toBe(false);
  });

  it("checks that a statement adds up", () => {
    expect(statementDifference(1_000, [500, -200], 1_300)).toBe(0);
    expect(statementDifference(1_000, [500], 1_300)).not.toBe(0);
  });
});

describe("statement CSV import", () => {
  it("parses quoted fields and detects the delimiter", () => {
    expect(parseCsv('Tanggal;Keterangan;Jumlah\n01/11/2026;"TRSF E-BANKING; DB";"1.500.000,00 DB"\n')).toEqual([
      ["Tanggal", "Keterangan", "Jumlah"],
      ["01/11/2026", "TRSF E-BANKING; DB", "1.500.000,00 DB"],
    ]);
  });

  it("parses Indonesian and English amounts", () => {
    expect(parseAmount("1.500.000,00 DB")).toBe(-1_500_000);
    expect(parseAmount("1,500,000.00 CR")).toBe(1_500_000);
    expect(parseAmount("Rp 250.000")).toBe(250_000);
    expect(parseAmount("(6.500)")).toBe(-6_500);
    expect(parseAmount("-12500")).toBe(-12_500);
    expect(parseAmount("12,5")).toBe(13);
    expect(parseAmount("abc")).toBeNull();
    expect(parseAmount("")).toBeNull();
  });

  it("parses statement dates", () => {
    expect(parseStatementDate("01/11/2026", "DMY")).toBe("2026-11-01");
    expect(parseStatementDate("2026-11-01", "DMY")).toBe("2026-11-01");
    expect(parseStatementDate("11/01/26", "MDY")).toBe("2026-11-01");
    expect(parseStatementDate("05/11", "DMY", 2026)).toBe("2026-11-05");
    expect(parseStatementDate("31/02/2026", "DMY")).toBeNull();
  });

  it("maps rows with separate debit/credit columns", () => {
    const rows = parseCsv("Date,Description,Debit,Credit\n02/11/2026,ADMIN FEE,15000,\n03/11/2026,TRANSFER IN,,2000000\nSaldo akhir,,,\n");
    const map = guessColumns(rows[0]);
    expect(map).toMatchObject({ date: 0, description: 1, debit: 2, credit: 3 });
    const { lines, skipped } = mapStatementRows(rows.slice(1), { date: 0, description: 1, debit: 2, credit: 3 }, { order: "DMY" });
    expect(lines).toEqual([
      { date: "2026-11-02", description: "ADMIN FEE", reference: undefined, amount: -15_000 },
      { date: "2026-11-03", description: "TRANSFER IN", reference: undefined, amount: 2_000_000 },
    ]);
    expect(skipped).toHaveLength(1);
  });
});

describe("P&L column helpers", () => {
  const table = {
    columns: [
      { key: "a", label: "This", format: "idr" },
      { key: "b", label: "Prior", format: "idr" },
    ],
    rows: [
      { kind: "section", label: "Revenue", values: [null, null] },
      { kind: "account", label: "Tuition", values: [150, 100] },
      { kind: "total", label: "Net", values: [50, 0] },
    ],
  } as unknown as PnlTable;

  it("adds change and percent columns", () => {
    const t = withChangeColumns(table);
    expect(t.columns.map((c) => c.key)).toEqual(["a", "b", "change", "pct"]);
    expect(t.rows[1].values).toEqual([150, 100, 50, 0.5]);
    expect(t.rows[2].values).toEqual([50, 0, 50, null]);
    expect(t.rows[0].values).toEqual([null, null, null, null]);
  });

  it("adds a total column", () => {
    const t = withTotalColumn(table, "Year");
    expect(t.rows[1].values.at(-1)).toBe(250);
    expect(t.rows[0].values.at(-1)).toBeNull();
  });
});
