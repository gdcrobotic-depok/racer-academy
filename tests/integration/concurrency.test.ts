import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db/prisma";
import { createDraftInvoice, issueInvoice } from "@/lib/services/billing/invoice.service";
import { processGatewayNotification, startGatewayCheckout } from "@/lib/services/billing/payment.service";
import { billSubscription } from "@/lib/services/billing/recurring-billing.service";
import { createSubscription } from "@/lib/services/billing/subscription.service";
import { bookTrial } from "@/lib/services/crm/trial-scheduling.service";
import { enrollStudent } from "@/lib/services/operations/batch.service";
import { buildMockNotification } from "@/lib/services/payments/mock.adapter";
import { dateKeyInZone } from "@/lib/utils/dates";
import { AppError } from "@/lib/utils/errors";
import {
  createBatch,
  createBranch,
  createCourse,
  createFamily,
  createKit,
  createKitType,
  createLead,
  createPlan,
  createRoom,
  createTeacher,
  createTrialSlot,
  enrol,
  resetDatabase,
  seedChartOfAccounts,
  TX,
} from "./support/fixtures";

/**
 * Real races: N transactions started together with Promise.allSettled on a pooled
 * connection. Each test asserts that exactly the allowed number succeed and that the
 * losers fail with a clean CONFLICT rather than corrupting state.
 */

const RACERS = 10;
const today = dateKeyInZone(new Date(), "Asia/Jakarta");

let branchId: string;
let teacherId: string;
let roomId: string;

beforeEach(async () => {
  await resetDatabase();
  await seedChartOfAccounts();
  branchId = (await createBranch("CON")).id;
  teacherId = (await createTeacher(branchId)).teacherId;
  roomId = (await createRoom(branchId, 20)).id;
});

function split<T>(results: PromiseSettledResult<T>[]) {
  const ok = results.filter((r): r is PromiseFulfilledResult<T> => r.status === "fulfilled").map((r) => r.value);
  const failed = results.filter((r): r is PromiseRejectedResult => r.status === "rejected").map((r) => r.reason as unknown);
  return { ok, failed };
}

const isConflict = (e: unknown) => e instanceof AppError && e.code === "CONFLICT";

describe("free-trial booking", () => {
  it("never oversells a slot: 10 parents race for 2 seats", async () => {
    const slot = await createTrialSlot({ branchId, teacherId, roomId, capacity: 2 });
    const leads = await Promise.all(Array.from({ length: RACERS }, () => createLead(branchId)));

    const { ok, failed } = split(
      await Promise.allSettled(
        leads.map((l) => prisma.$transaction((tx) => bookTrial(tx, { leadId: l.id, slotId: slot.id, actorId: null, minLeadMinutes: 0 }), TX)),
      ),
    );

    expect(ok).toHaveLength(2);
    expect(failed).toHaveLength(RACERS - 2);
    expect(failed.every(isConflict)).toBe(true);

    const s = await prisma.trialSlot.findUniqueOrThrow({ where: { id: slot.id }, select: { bookedCount: true } });
    expect(s.bookedCount).toBe(2);
    expect(await prisma.trialBooking.count({ where: { slotId: slot.id, status: "BOOKED" } })).toBe(2);
    expect(await prisma.lead.count({ where: { status: "TRIAL_BOOKED" } })).toBe(2);
    // Losers left no trace: no queued messages for bookings that do not exist.
    const jobs = await prisma.notificationJob.findMany({ select: { entityId: true } });
    const bookings = new Set((await prisma.trialBooking.findMany({ select: { id: true } })).map((b) => b.id));
    expect(jobs.every((j) => j.entityId && bookings.has(j.entityId))).toBe(true);
  });

  it("is limited by free kits, not just seats", async () => {
    const kitType = await createKitType();
    await createKit(branchId, kitType.id); // one kit for four seats
    const slot = await createTrialSlot({ branchId, teacherId, roomId, capacity: 4, kitTypeId: kitType.id });
    const leads = await Promise.all(Array.from({ length: 6 }, () => createLead(branchId)));

    const { ok, failed } = split(
      await Promise.allSettled(
        leads.map((l) => prisma.$transaction((tx) => bookTrial(tx, { leadId: l.id, slotId: slot.id, actorId: null, minLeadMinutes: 0 }), TX)),
      ),
    );

    expect(ok).toHaveLength(1);
    expect(failed.every(isConflict)).toBe(true);
    // Failed bookings rolled back their seat increment.
    const s = await prisma.trialSlot.findUniqueOrThrow({ where: { id: slot.id }, select: { bookedCount: true } });
    expect(s.bookedCount).toBe(1);
    expect(await prisma.trialBooking.count({ where: { kitId: { not: null } } })).toBe(1);
  });

  it("books one trial per child even when the parent double-submits", async () => {
    const [s1, s2, s3] = await Promise.all([
      createTrialSlot({ branchId, teacherId, roomId, capacity: 5 }),
      createTrialSlot({ branchId, teacherId, roomId, capacity: 5 }),
      createTrialSlot({ branchId, teacherId, roomId, capacity: 5 }),
    ]);
    const lead = await createLead(branchId);

    const { ok } = split(
      await Promise.allSettled(
        [s1, s2, s3, s1].map((s) =>
          prisma.$transaction((tx) => bookTrial(tx, { leadId: lead.id, slotId: s.id, actorId: null, minLeadMinutes: 0 }), TX),
        ),
      ),
    );

    expect(ok).toHaveLength(1);
    expect(await prisma.trialBooking.count({ where: { leadId: lead.id } })).toBe(1);
    const total = await prisma.trialSlot.aggregate({ _sum: { bookedCount: true } });
    expect(total._sum.bookedCount).toBe(1);
  });
});

describe("enrolment capacity", () => {
  it("fills a 3-seat batch exactly once under an 8-way race", async () => {
    const course = await createCourse();
    const batch = await createBatch({ branchId, courseId: course.id, teacherId, roomId, capacity: 3 });
    const families = await Promise.all(Array.from({ length: 8 }, () => createFamily(branchId)));

    const { ok, failed } = split(
      await Promise.allSettled(
        families.map((f) => prisma.$transaction((tx) => enrollStudent(tx, { batchId: batch.id, studentId: f.studentId, startDate: today }), TX)),
      ),
    );

    expect(ok).toHaveLength(3);
    expect(failed.every(isConflict)).toBe(true);
    expect(await prisma.enrollment.count({ where: { batchId: batch.id, status: "ACTIVE" } })).toBe(3);
  });
});

describe("invoice numbering", () => {
  it("issues 20 concurrent invoices with unique, gap-free numbers", async () => {
    const family = await createFamily(branchId);
    const drafts = [];
    for (let i = 0; i < 20; i++) {
      drafts.push(
        await prisma.$transaction(
          (tx) =>
            createDraftInvoice(tx, {
              branchId,
              guardianId: family.guardianId,
              issueDate: "2026-11-05",
              dueDate: "2026-11-12",
              lines: [{ type: "OTHER", description: `Line ${i}`, quantity: 1, unitPrice: 10_000, discount: 0 }],
              taxRate: 0,
              createdById: null,
            }),
          TX,
        ),
      );
    }

    const { ok, failed } = split(await Promise.allSettled(drafts.map((d) => prisma.$transaction((tx) => issueInvoice(tx, d.id), TX))));
    expect(failed).toHaveLength(0);

    const expected = Array.from({ length: 20 }, (_, i) => `INV/CON/202611/${String(i + 1).padStart(4, "0")}`);
    expect([...ok].sort()).toEqual(expected);
  });

  it("rolls the counter back with the transaction (no gaps from failures)", async () => {
    const family = await createFamily(branchId);
    const draft = await prisma.$transaction(
      (tx) =>
        createDraftInvoice(tx, {
          branchId,
          guardianId: family.guardianId,
          issueDate: "2026-12-01",
          dueDate: "2026-12-08",
          lines: [{ type: "OTHER", description: "x", quantity: 1, unitPrice: 1_000, discount: 0 }],
          taxRate: 0,
          createdById: null,
        }),
      TX,
    );
    await expect(
      prisma.$transaction(async (tx) => {
        await issueInvoice(tx, draft.id);
        throw new Error("boom after numbering");
      }, TX),
    ).rejects.toThrow("boom");
    expect(await prisma.$transaction((tx) => issueInvoice(tx, draft.id), TX)).toBe("INV/CON/202612/0001");
  });
});

describe("recurring billing", () => {
  it("bills a subscription once even if the cron overlaps itself", async () => {
    const course = await createCourse();
    const batch = await createBatch({ branchId, courseId: course.id, teacherId, roomId, capacity: 8 });
    const family = await createFamily(branchId);
    const enrollment = await enrol(batch.id, family.studentId);
    const plan = await createPlan({ cycle: "MONTHLY", price: 500_000 });
    const { subscriptionId } = await prisma.$transaction(
      (tx) =>
        createSubscription(tx, {
          enrollmentId: enrollment.id,
          planId: plan.id,
          guardianId: family.guardianId,
          startDate: today,
          discountPercent: 0,
          paymentTermDays: 7,
          billNow: false,
        }),
      TX,
    );

    const { ok } = split(
      await Promise.allSettled(Array.from({ length: 5 }, () => prisma.$transaction((tx) => billSubscription(tx, subscriptionId), TX))),
    );
    expect(ok.filter(Boolean)).toHaveLength(1);
    expect(await prisma.invoice.count({ where: { subscriptionId } })).toBe(1);
  });
});

describe("payment webhooks", () => {
  it("credits once when the same notification arrives 5 times at once", async () => {
    const family = await createFamily(branchId);
    const invoiceId = await prisma.$transaction(async (tx) => {
      const d = await createDraftInvoice(tx, {
        branchId,
        guardianId: family.guardianId,
        issueDate: today,
        dueDate: today,
        lines: [{ type: "EVENT_FEE", description: "Robot cup", quantity: 1, unitPrice: 250_000, discount: 0 }],
        taxRate: 0,
        createdById: null,
      });
      await issueInvoice(tx, d.id);
      return d.id;
    }, TX);
    await startGatewayCheckout({ invoiceId, method: "QRIS", returnUrl: "http://localhost/r" });
    const { orderId } = await prisma.payment.findFirstOrThrow({ where: { invoiceId }, select: { orderId: true } });
    const body = JSON.stringify(buildMockNotification(orderId, "SUCCEEDED", 250_000));

    const results = await Promise.all(Array.from({ length: 5 }, () => processGatewayNotification("MOCK", new Headers(), body)));
    expect(results.every((r) => r.status === 200)).toBe(true);

    const inv = await prisma.invoice.findUniqueOrThrow({ where: { id: invoiceId }, select: { status: true, amountPaid: true } });
    expect(inv.status).toBe("PAID");
    expect(Number(inv.amountPaid)).toBe(250_000);
    expect(await prisma.notificationJob.count({ where: { event: "PAYMENT_RECEIVED" } })).toBeLessThanOrEqual(2); // WA (+ email if any) once
    expect(await prisma.paymentWebhookEvent.count()).toBe(1);
  });
});
