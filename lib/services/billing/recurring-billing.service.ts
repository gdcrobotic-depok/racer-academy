import "server-only";
import { prisma, type Db } from "@/lib/db/prisma";
import { BILL_AHEAD_DAYS } from "@/lib/constants/billing";
import { addDaysToKey, dateFromKey, dateKeyInZone, dateKeyOfDateColumn, DEFAULT_TIMEZONE } from "@/lib/utils/dates";
import { toRupiah } from "@/lib/utils/money";
import { createDraftInvoice, issueInvoice, type DraftLine } from "./invoice.service";
import { billingPeriod, percentOf } from "./invoice-math";

const monthLabel = (key: string) =>
  new Intl.DateTimeFormat("id-ID", { month: "long", year: "numeric", timeZone: "UTC" }).format(dateFromKey(key));
const shortLabel = (key: string) =>
  new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(dateFromKey(key));

/**
 * Issues the next invoice for one subscription if it is due (period starts within
 * BILL_AHEAD_DAYS). Safe to call repeatedly: the subscription row is locked and an
 * invoice for the same period is never created twice (also a DB unique key).
 * Returns null when nothing was due. `force` bills the next period even when it starts
 * later than the bill-ahead window (online registration pays the first period up front).
 */
export async function billSubscription(tx: Db, subscriptionId: string, opts: { today?: string; force?: boolean } = {}) {
  await tx.$queryRaw`select id from subscriptions where id = ${subscriptionId}::uuid for update`;

  const sub = await tx.subscription.findUnique({
    where: { id: subscriptionId },
    select: {
      status: true,
      nextBillingDate: true,
      billingDay: true,
      endDate: true,
      priceOverride: true,
      discountPercent: true,
      paymentTermDays: true,
      branchId: true,
      guardianId: true,
      plan: { select: { cycle: true, price: true, termMonths: true, registrationFee: true, taxRate: true, sessionsIncluded: true } },
      enrollment: {
        select: {
          status: true,
          studentId: true,
          batch: { select: { name: true, branch: { select: { timezone: true } }, course: { select: { name: true } } } },
        },
      },
      _count: { select: { invoices: { where: { status: { not: "VOID" } } } } },
    },
  });
  if (!sub || sub.status !== "ACTIVE") return null;

  if (sub.enrollment.status === "WITHDRAWN" || sub.enrollment.status === "COMPLETED") {
    await tx.subscription.update({ where: { id: subscriptionId }, data: { status: "ENDED" } });
    return null;
  }

  const today = opts.today ?? dateKeyInZone(new Date(), sub.enrollment.batch.branch.timezone);
  const start = dateKeyOfDateColumn(sub.nextBillingDate);
  if (!opts.force && start > addDaysToKey(today, BILL_AHEAD_DAYS)) return null;

  const endKey = sub.endDate ? dateKeyOfDateColumn(sub.endDate) : null;
  if (endKey && start > endKey) {
    await tx.subscription.update({ where: { id: subscriptionId }, data: { status: "ENDED" } });
    return null;
  }

  const period = billingPeriod({
    cycle: sub.plan.cycle,
    periodStart: start,
    billingDay: sub.billingDay,
    termMonths: sub.plan.termMonths,
    endDate: endKey,
  });

  const advance = () =>
    tx.subscription.update({
      where: { id: subscriptionId },
      data: {
        nextBillingDate: dateFromKey(period.nextBillingDate ?? start),
        lastBilledPeriodEnd: period.periodEnd ? dateFromKey(period.periodEnd) : null,
        status: period.nextBillingDate ? "ACTIVE" : "ENDED",
      },
    });

  // Already billed (e.g. manual retry after a crash between invoice and pointer update).
  const existing = await tx.invoice.findFirst({
    where: { subscriptionId, periodStart: dateFromKey(start) },
    select: { id: true, number: true },
  });
  if (existing) {
    await advance();
    return null;
  }

  const price = toRupiah(sub.priceOverride ?? sub.plan.price);
  const { course, name: batchName } = sub.enrollment.batch;
  const label =
    sub.plan.cycle === "MONTHLY"
      ? monthLabel(start)
      : sub.plan.cycle === "PACKAGE"
        ? `${sub.plan.sessionsIncluded ?? ""} sesi`.trim()
        : period.periodEnd
          ? `${shortLabel(start)} – ${shortLabel(period.periodEnd)}`
          : shortLabel(start);

  const lines: DraftLine[] = [
    {
      type: "TUITION",
      description: `${course.name} — ${batchName} (${label})`,
      quantity: 1,
      unitPrice: price,
      discount: percentOf(price, Number(sub.discountPercent)),
    },
  ];
  const registrationFee = toRupiah(sub.plan.registrationFee);
  if (sub._count.invoices === 0 && registrationFee > 0) {
    lines.push({ type: "REGISTRATION", description: "Biaya pendaftaran", quantity: 1, unitPrice: registrationFee, discount: 0 });
  }

  const termDue = addDaysToKey(today, sub.paymentTermDays);
  const draft = await createDraftInvoice(tx, {
    branchId: sub.branchId,
    guardianId: sub.guardianId,
    studentId: sub.enrollment.studentId,
    subscriptionId,
    periodStart: start,
    periodEnd: period.periodEnd,
    issueDate: today,
    dueDate: termDue > start ? termDue : start,
    lines,
    taxRate: Number(sub.plan.taxRate),
    createdById: null,
  });
  const number = await issueInvoice(tx, draft.id);
  await advance();
  return { invoiceId: draft.id, number };
}

/** Daily cron: bill every due subscription, each in its own transaction. */
export async function generateDueInvoices() {
  const horizon = dateFromKey(addDaysToKey(dateKeyInZone(new Date(), DEFAULT_TIMEZONE), BILL_AHEAD_DAYS + 1));
  const due = await prisma.subscription.findMany({
    where: { status: "ACTIVE", nextBillingDate: { lte: horizon } },
    orderBy: { nextBillingDate: "asc" },
    take: 1000,
    select: { id: true },
  });

  const result = { checked: due.length, issued: [] as string[], failed: [] as string[] };
  for (const { id } of due) {
    try {
      const invoice = await prisma.$transaction((tx) => billSubscription(tx, id), { timeout: 20_000 });
      if (invoice) result.issued.push(invoice.number);
    } catch (error) {
      console.error(`[billing] subscription ${id} failed`, error);
      result.failed.push(id);
    }
  }
  return result;
}

/** Daily cron: unpaid invoices past their due date become OVERDUE. */
export async function markOverdueInvoices() {
  const today = dateFromKey(dateKeyInZone(new Date(), DEFAULT_TIMEZONE));
  const { count } = await prisma.invoice.updateMany({
    where: { status: { in: ["PENDING", "PARTIALLY_PAID"] }, dueDate: { lt: today } },
    data: { status: "OVERDUE" },
  });
  return count;
}
