import { beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db/prisma";
import { postJournal } from "@/lib/services/accounting/journal.service";
import { postPendingLedger, recognizeDeferredRevenue } from "@/lib/services/accounting/ledger-sync.service";
import { balanceSheetReport, cashFlowReport, trialBalanceReport } from "@/lib/services/accounting/reports.service";
import { voidInvoice } from "@/lib/services/billing/invoice.service";
import { processGatewayNotification, startGatewayCheckout } from "@/lib/services/billing/payment.service";
import { billSubscription } from "@/lib/services/billing/recurring-billing.service";
import { createSubscription } from "@/lib/services/billing/subscription.service";
import { buildMockNotification } from "@/lib/services/payments/mock.adapter";
import { dateKeyInZone } from "@/lib/utils/dates";
import {
  balancesByKey,
  createBatch,
  createBranch,
  createCourse,
  createFamily,
  createPlan,
  createRoom,
  createTeacher,
  enrol,
  resetDatabase,
  seedChartOfAccounts,
  TX,
} from "./support/fixtures";

/**
 * Billing documents → general ledger, end to end, on the real schema and triggers:
 * subscription invoice → gateway payment (+ duplicate webhook) → refund → void.
 * Tests in this file run in order and build on each other.
 */

let branchId: string;
let guardianId: string;
let enrollmentId: string;
let invoiceId: string;
let orderId: string;
const today = dateKeyInZone(new Date(), "Asia/Jakarta");

const TOTAL = 745_000; // 550 000 tuition − 10 % + 250 000 registration

const notify = (status: "SUCCEEDED" | "REFUNDED", order: string, amount: number) =>
  processGatewayNotification("MOCK", new Headers(), JSON.stringify(buildMockNotification(order, status, amount)));

const entriesFor = (where: { invoiceId?: string; paymentId?: string }) =>
  prisma.journalEntry.findMany({ where, orderBy: { createdAt: "asc" }, select: { sourceType: true, status: true } });

async function expectBooksBalanced() {
  const tb = await trialBalanceReport(prisma, { asOf: "2099-12-31" });
  expect(tb.totalDebit).toBe(tb.totalCredit);
  const bs = await balanceSheetReport(prisma, { asOf: "2099-12-31" });
  expect(bs.difference).toBe(0);
  const cf = await cashFlowReport(prisma, { from: "2000-01-01", to: "2099-12-31" });
  expect(cf.reconciliationDifference).toBe(0);
}

beforeAll(async () => {
  await resetDatabase();
  await seedChartOfAccounts();

  const branch = await createBranch("LED");
  branchId = branch.id;
  const teacher = await createTeacher(branchId);
  const course = await createCourse();
  const room = await createRoom(branchId);
  const batch = await createBatch({ branchId, courseId: course.id, teacherId: teacher.teacherId, roomId: room.id, capacity: 8 });
  const family = await createFamily(branchId);
  guardianId = family.guardianId;
  enrollmentId = (await enrol(batch.id, family.studentId)).id;

  const plan = await createPlan({ cycle: "MONTHLY", price: 550_000, registrationFee: 250_000 });
  const sub = await prisma.$transaction(
    (tx) =>
      createSubscription(tx, {
        enrollmentId,
        planId: plan.id,
        guardianId,
        startDate: today,
        discountPercent: 10,
        paymentTermDays: 7,
        billNow: true,
      }),
    TX,
  );
  invoiceId = sub.invoice!.invoiceId;
});

describe("invoice → ledger", () => {
  it("bills the subscription with discount and registration fee", async () => {
    const inv = await prisma.invoice.findUniqueOrThrow({ where: { id: invoiceId }, select: { status: true, total: true, number: true } });
    expect(inv.status).toBe("PENDING");
    expect(Number(inv.total)).toBe(TOTAL);
    expect(inv.number).toMatch(/^INV\/LED\/\d{6}\/0001$/);
  });

  it("posts receivable, revenue and contra-revenue", async () => {
    const run = await postPendingLedger({ recognise: false });
    expect(run).toMatchObject({ invoices: 1, payments: 0, failed: [] });

    const b = await balancesByKey();
    expect(b.AR_TUITION).toBe(TOTAL);
    expect(b.REV_TUITION_MONTHLY).toBe(550_000);
    expect(b.REV_DISCOUNTS).toBe(55_000);
    expect(b.REV_REGISTRATION).toBe(250_000);
    await expectBooksBalanced();
  });

  it("is idempotent: a second run posts nothing", async () => {
    const before = await prisma.journalEntry.count();
    const run = await postPendingLedger({ recognise: false });
    expect(run).toMatchObject({ invoices: 0, payments: 0, refunds: 0, voids: 0, expenses: 0 });
    expect(await prisma.journalEntry.count()).toBe(before);
  });
});

describe("payment → ledger", () => {
  it("credits the invoice from the gateway webhook", async () => {
    await startGatewayCheckout({ invoiceId, method: "QRIS", returnUrl: "http://localhost/return" });
    const payment = await prisma.payment.findFirstOrThrow({ where: { invoiceId, status: "PENDING" }, select: { orderId: true } });
    orderId = payment.orderId;

    const result = await notify("SUCCEEDED", orderId, TOTAL);
    expect(result).toMatchObject({ status: 200, body: { ok: true, outcome: "credited" } });
    const inv = await prisma.invoice.findUniqueOrThrow({ where: { id: invoiceId }, select: { status: true, amountPaid: true } });
    expect(inv.status).toBe("PAID");
    expect(Number(inv.amountPaid)).toBe(TOTAL);
  });

  it("ignores a redelivered webhook", async () => {
    const again = await notify("SUCCEEDED", orderId, TOTAL);
    expect(again.body).toMatchObject({ duplicate: true });
    expect(await prisma.payment.count({ where: { invoiceId, status: "SUCCEEDED" } })).toBe(1);
  });

  it("rejects a notification whose amount does not match", async () => {
    const forged = await notify("REFUNDED", orderId, TOTAL + 1);
    expect(forged.body).toMatchObject({ ok: false });
    const p = await prisma.payment.findUniqueOrThrow({ where: { orderId }, select: { status: true } });
    expect(p.status).toBe("SUCCEEDED");
  });

  it("moves the receivable into gateway clearing", async () => {
    expect(await postPendingLedger({ recognise: false })).toMatchObject({ payments: 1 });
    const b = await balancesByKey();
    expect(b.AR_TUITION).toBe(0);
    expect(b.GATEWAY_CLEARING).toBe(TOTAL);
    await expectBooksBalanced();
  });
});

describe("refund → ledger", () => {
  it("reopens the invoice and reverses the receipt", async () => {
    expect((await notify("REFUNDED", orderId, TOTAL)).body).toMatchObject({ outcome: "refunded" });
    const inv = await prisma.invoice.findUniqueOrThrow({ where: { id: invoiceId }, select: { status: true, amountPaid: true } });
    expect(Number(inv.amountPaid)).toBe(0);
    expect(["PENDING", "OVERDUE"]).toContain(inv.status);

    expect(await postPendingLedger({ recognise: false })).toMatchObject({ refunds: 1 });
    const b = await balancesByKey();
    expect(b.AR_TUITION).toBe(TOTAL);
    expect(b.GATEWAY_CLEARING).toBe(0);
    await expectBooksBalanced();
  });
});

describe("void → ledger", () => {
  it("reverses the posted invoice so revenue and receivables return to zero", async () => {
    await prisma.$transaction((tx) => voidInvoice(tx, { invoiceId, reason: "Enrolled by mistake" }), TX);
    expect(await postPendingLedger({ recognise: false })).toMatchObject({ voids: 1 });

    const b = await balancesByKey();
    for (const key of ["AR_TUITION", "REV_TUITION_MONTHLY", "REV_DISCOUNTS", "REV_REGISTRATION", "GATEWAY_CLEARING"]) {
      expect(b[key], key).toBe(0);
    }
    expect((await entriesFor({ invoiceId })).map((e) => `${e.sourceType}:${e.status}`)).toEqual(["INVOICE:REVERSED", "REVERSAL:POSTED"]);
    await expectBooksBalanced();
  });

  it("does not post the void twice", async () => {
    expect(await postPendingLedger({ recognise: false })).toMatchObject({ voids: 0 });
  });
});

describe("overpayment", () => {
  it("credits the invoice once and parks the surplus in customer credit", async () => {
    // A second, fresh invoice (manual) paid through two open checkouts.
    const { createDraftInvoice, issueInvoice } = await import("@/lib/services/billing/invoice.service");
    const inv2 = await prisma.$transaction(async (tx) => {
      const d = await createDraftInvoice(tx, {
        branchId,
        guardianId,
        issueDate: today,
        dueDate: today,
        lines: [{ type: "KIT_SALE", description: "Spare kit", quantity: 1, unitPrice: 400_000, discount: 0 }],
        taxRate: 0,
        createdById: null,
      });
      await issueInvoice(tx, d.id);
      return d.id;
    }, TX);

    await startGatewayCheckout({ invoiceId: inv2, method: "QRIS", returnUrl: "http://localhost/r" });
    await startGatewayCheckout({ invoiceId: inv2, method: "VIRTUAL_ACCOUNT", returnUrl: "http://localhost/r" });
    const pending = await prisma.payment.findMany({ where: { invoiceId: inv2, status: "PENDING" }, select: { orderId: true } });
    expect(pending).toHaveLength(2);
    for (const p of pending) await notify("SUCCEEDED", p.orderId, 400_000);

    const inv = await prisma.invoice.findUniqueOrThrow({ where: { id: inv2 }, select: { status: true, amountPaid: true } });
    expect(inv.status).toBe("PAID");
    expect(Number(inv.amountPaid)).toBe(400_000);

    await postPendingLedger({ recognise: false });
    const b = await balancesByKey();
    expect(b.CUSTOMER_CREDIT).toBe(400_000);
    expect(b.GATEWAY_CLEARING).toBe(800_000);
    expect(b.AR_TUITION).toBe(0);
    await expectBooksBalanced();
  });
});

describe("term package revenue recognition", () => {
  it("defers the term invoice and recognises it month by month", async () => {
    const plan = await createPlan({ cycle: "TERM", price: 1_840_000, termMonths: 3 });
    const fam = await createFamily(branchId);
    const course = await createCourse();
    const teacher = await createTeacher(branchId);
    const room = await createRoom(branchId);
    const batch = await createBatch({ branchId, courseId: course.id, teacherId: teacher.teacherId, roomId: room.id, capacity: 8 });
    const enrollment = await enrol(batch.id, fam.studentId);

    const sub = await prisma.$transaction(
      (tx) =>
        createSubscription(tx, {
          enrollmentId: enrollment.id,
          planId: plan.id,
          guardianId: fam.guardianId,
          startDate: "2026-11-01",
          discountPercent: 0,
          paymentTermDays: 7,
          billNow: false,
        }),
      TX,
    );
    const billed = await prisma.$transaction((tx) => billSubscription(tx, sub.subscriptionId, { today: "2026-10-28" }), TX);
    expect(billed).not.toBeNull();
    await postPendingLedger({ recognise: false });

    const deferredBefore = (await balancesByKey()).DEFERRED_TUITION;
    expect(deferredBefore).toBe(1_840_000);

    // Nov 1 – Jan 31 = 92 days; November = 30 days → 600 000.
    expect(await recognizeDeferredRevenue("2026-11-30")).toEqual({ posted: 1 });
    expect((await balancesByKey()).REV_TUITION_TERM).toBe(600_000);
    expect(await recognizeDeferredRevenue("2026-11-30")).toEqual({ posted: 0 }); // idempotent

    expect(await recognizeDeferredRevenue("2027-01-31")).toEqual({ posted: 1 });
    const b = await balancesByKey();
    expect(b.REV_TUITION_TERM).toBe(1_840_000);
    expect(b.DEFERRED_TUITION).toBe(0);
    await expectBooksBalanced();
  });
});

describe("database guards", () => {
  it("refuses to commit an unbalanced entry", async () => {
    const period = await prisma.fiscalPeriod.upsert({
      where: { year_month: { year: 2026, month: 10 } },
      update: {},
      create: { year: 2026, month: 10, startDate: new Date("2026-10-01T00:00:00Z"), endDate: new Date("2026-10-31T00:00:00Z") },
      select: { id: true },
    });
    const [bank, capital] = await Promise.all([
      prisma.account.findUniqueOrThrow({ where: { systemKey: "BANK_OPERATING" }, select: { id: true } }),
      prisma.account.findUniqueOrThrow({ where: { systemKey: "OWNER_CAPITAL" }, select: { id: true } }),
    ]);

    await expect(
      prisma.$transaction(async (tx) => {
        const e = await tx.journalEntry.create({
          data: {
            number: "TEST-UNBALANCED",
            branchId,
            fiscalPeriodId: period.id,
            entryDate: new Date("2026-10-15T00:00:00Z"),
            description: "Unbalanced",
            sourceType: "MANUAL",
            lines: {
              create: [
                { lineNo: 1, accountId: bank.id, branchId, debit: 100 },
                { lineNo: 2, accountId: capital.id, branchId, credit: 90 },
              ],
            },
          },
          select: { id: true },
        });
        await tx.journalEntry.update({ where: { id: e.id }, data: { status: "POSTED" } });
      }),
    ).rejects.toThrow(/unbalanced/i);
    expect(await prisma.journalEntry.count({ where: { number: "TEST-UNBALANCED" } })).toBe(0);
  });

  it("blocks manual posting into a locked period and moves system postings to today", async () => {
    await prisma.fiscalPeriod.upsert({
      where: { year_month: { year: 2025, month: 1 } },
      update: { status: "LOCKED" },
      create: { year: 2025, month: 1, startDate: new Date("2025-01-01T00:00:00Z"), endDate: new Date("2025-01-31T00:00:00Z"), status: "LOCKED" },
    });
    const lines = [
      { account: { systemKey: "BANK_OPERATING" }, debit: 1_000, credit: 0 },
      { account: { systemKey: "OWNER_CAPITAL" }, debit: 0, credit: 1_000 },
    ];
    const base = { branchId, entryDate: "2025-01-15", description: "Late capital", sourceType: "MANUAL" as const, lines, createdById: null };

    await expect(prisma.$transaction((tx) => postJournal(tx, { ...base, mode: "manual" }), TX)).rejects.toThrow(/locked/i);
    const moved = await prisma.$transaction((tx) => postJournal(tx, { ...base, mode: "system" }), TX);
    expect(moved.entryDate).toBe(today);
  });
});
