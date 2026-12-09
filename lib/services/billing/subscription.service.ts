import "server-only";
import type { Db } from "@/lib/db/prisma";
import { dateFromKey, dateKeyOfDateColumn } from "@/lib/utils/dates";
import { Errors } from "@/lib/utils/errors";
import { billingDayFor } from "./invoice-math";
import { billSubscription } from "./recurring-billing.service";

type BranchFilter = { branchId?: { in: string[] } };

export interface CreateSubscriptionInput {
  enrollmentId: string;
  planId: string;
  guardianId: string;
  startDate: string;
  priceOverride?: number;
  discountPercent: number;
  paymentTermDays: number;
  /** Issue the first invoice right away when it is due within the bill-ahead window. */
  billNow: boolean;
}

/** One subscription per enrolment; the payer must be a guardian of the student. */
export async function createSubscription(tx: Db, input: CreateSubscriptionInput) {
  const enrollment = await tx.enrollment.findUnique({
    where: { id: input.enrollmentId },
    select: {
      status: true,
      studentId: true,
      endDate: true,
      subscription: { select: { id: true } },
      batch: { select: { branchId: true, courseId: true, endDate: true } },
    },
  });
  if (!enrollment) throw Errors.notFound("Enrollment");
  if (enrollment.status !== "ACTIVE") throw Errors.conflict("Billing can only be set up for an active enrolment.");
  if (enrollment.subscription) throw Errors.conflict("This enrolment already has billing set up.");

  const plan = await tx.billingPlan.findFirst({
    where: { id: input.planId, isActive: true },
    select: { courseId: true, branchId: true },
  });
  if (!plan) throw Errors.validation("Plan not found", { planId: ["Pick an active plan"] });
  if (plan.courseId && plan.courseId !== enrollment.batch.courseId) {
    throw Errors.validation("This plan is for a different course", { planId: ["Wrong course"] });
  }
  if (plan.branchId && plan.branchId !== enrollment.batch.branchId) {
    throw Errors.validation("This plan belongs to another branch", { planId: ["Wrong branch"] });
  }

  const link = await tx.studentGuardian.findUnique({
    where: { studentId_guardianId: { studentId: enrollment.studentId, guardianId: input.guardianId } },
    select: { studentId: true },
  });
  if (!link) throw Errors.validation("The payer must be a guardian of the student", { guardianId: ["Not a guardian"] });

  const end = enrollment.endDate ?? enrollment.batch.endDate;
  if (end && input.startDate > dateKeyOfDateColumn(end)) {
    throw Errors.validation("Billing starts after the class ends", { startDate: ["After the end date"] });
  }

  const sub = await tx.subscription.create({
    data: {
      enrollmentId: input.enrollmentId,
      guardianId: input.guardianId,
      planId: input.planId,
      branchId: enrollment.batch.branchId,
      priceOverride: input.priceOverride ?? null,
      discountPercent: input.discountPercent,
      billingDay: billingDayFor(input.startDate),
      paymentTermDays: input.paymentTermDays,
      startDate: dateFromKey(input.startDate),
      nextBillingDate: dateFromKey(input.startDate),
      endDate: end ?? null,
    },
    select: { id: true },
  });

  const invoice = input.billNow ? await billSubscription(tx, sub.id) : null;
  return { subscriptionId: sub.id, invoice };
}

export async function changeSubscriptionStatus(tx: Db, subscriptionId: string, action: "pause" | "resume" | "cancel") {
  const sub = await tx.subscription.findUnique({ where: { id: subscriptionId }, select: { status: true } });
  if (!sub) throw Errors.notFound("Subscription");

  const allowed: Record<typeof action, string[]> = { pause: ["ACTIVE"], resume: ["PAUSED"], cancel: ["ACTIVE", "PAUSED"] };
  if (!allowed[action].includes(sub.status)) throw Errors.conflict(`A ${sub.status.toLowerCase()} subscription cannot ${action}.`);

  await tx.subscription.update({
    where: { id: subscriptionId },
    data:
      action === "pause"
        ? { status: "PAUSED" }
        : action === "resume"
          ? { status: "ACTIVE" }
          : { status: "CANCELLED", cancelledAt: new Date() },
  });
}

export async function listSubscriptions(
  db: Db,
  branchFilter: BranchFilter,
  status?: string,
  /** Inclusive range on the start date or the next invoice date (YYYY-MM-DD). */
  range: { from?: string; to?: string; dateBy?: "start" | "next" } = {},
) {
  const dates =
    range.from || range.to
      ? {
          [range.dateBy === "next" ? "nextBillingDate" : "startDate"]: {
            ...(range.from ? { gte: new Date(`${range.from}T00:00:00Z`) } : {}),
            ...(range.to ? { lte: new Date(`${range.to}T00:00:00Z`) } : {}),
          },
        }
      : {};
  return db.subscription.findMany({
    where: { ...branchFilter, ...dates, ...(status ? { status: status as "ACTIVE" } : {}) },
    orderBy: [{ status: "asc" }, { nextBillingDate: "asc" }],
    take: 300,
    select: {
      id: true,
      status: true,
      nextBillingDate: true,
      priceOverride: true,
      discountPercent: true,
      plan: { select: { name: true, cycle: true, price: true } },
      guardian: { select: { fullName: true } },
      enrollment: {
        select: {
          student: { select: { id: true, fullName: true } },
          batch: { select: { code: true, course: { select: { name: true } } } },
        },
      },
      _count: { select: { invoices: true } },
    },
  });
}
