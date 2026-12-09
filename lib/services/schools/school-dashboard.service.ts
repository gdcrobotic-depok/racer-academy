import "server-only";
import type { Db } from "@/lib/db/prisma";
import { addDaysToKey, dateFromKey, dateKeyOfDateColumn } from "@/lib/utils/dates";
import { toRupiah } from "@/lib/utils/money";
import { schoolArAging } from "./school-billing.service";
import { addMonths, contractValue, funnel, monthStart, pipelineSummary } from "./school-math";

/**
 * Everything management needs to see the extracurricular revenue stream end to end:
 * pipeline → demos → contracts → delivery (sessions, attendance) → invoiced → collected → owed.
 */
export async function schoolDashboard(db: Db, opts: { branchIds?: string[]; from: string; to: string; today: string }) {
  const branch = opts.branchIds ? { branchId: { in: opts.branchIds } } : {};
  const schoolBranch = opts.branchIds ? { school: { branchId: { in: opts.branchIds } } } : {};
  const fromD = dateFromKey(opts.from);
  const toD = dateFromKey(opts.to);
  const toEnd = new Date(toD.getTime() + 86_400_000);

  const [deals, demos, upcomingDemos, contracts, invoicesInRange, paymentsInRange, aging] = await Promise.all([
    db.schoolDeal.findMany({
      where: schoolBranch,
      select: { id: true, stage: true, expectedValue: true, createdAt: true, wonAt: true, lostAt: true, nextFollowUpOn: true, title: true, school: { select: { id: true, name: true } }, demos: { where: { status: "DONE" }, select: { id: true }, take: 1 } },
    }),
    db.schoolDemo.findMany({ where: { ...branch, scheduledAt: { gte: fromD, lt: toEnd } }, select: { status: true, outcome: true, actualParticipants: true } }),
    db.schoolDemo.findMany({
      where: { ...branch, status: "SCHEDULED", scheduledAt: { gte: new Date(), lt: new Date(Date.now() + 30 * 86_400_000) } },
      orderBy: { scheduledAt: "asc" },
      take: 8,
      select: { id: true, scheduledAt: true, audience: true, school: { select: { id: true, name: true } }, branch: { select: { timezone: true } }, teacher: { select: { user: { select: { fullName: true } } } } },
    }),
    db.schoolContract.findMany({
      where: { ...branch, status: { in: ["ACTIVE", "COMPLETED", "TERMINATED", "SENT", "DRAFT"] } },
      select: {
        id: true,
        number: true,
        title: true,
        status: true,
        startDate: true,
        endDate: true,
        pricingModel: true,
        pricePerStudent: true,
        minBilledStudents: true,
        flatFee: true,
        plannedSessions: true,
        schoolId: true,
        school: { select: { name: true } },
        batch: { select: { id: true, _count: { select: { enrollments: { where: { status: "ACTIVE" } } } } } },
      },
    }),
    db.schoolInvoice.findMany({ where: { ...branch, status: { not: "VOID" }, issueDate: { gte: fromD, lte: toD } }, select: { total: true, subtotal: true } }),
    db.schoolPayment.findMany({ where: { ...branch, status: "POSTED", paymentDate: { gte: fromD, lte: toD } }, select: { amount: true, withholdingAmount: true } }),
    schoolArAging(db, { branchIds: opts.branchIds, today: opts.today }),
  ]);

  // ── Pipeline ──────────────────────────────────────────────────────────────────
  const open = deals.filter((d) => d.stage !== "WON" && d.stage !== "LOST");
  const closedInRange = deals.filter((d) => (d.wonAt && d.wonAt >= fromD && d.wonAt < toEnd) || (d.lostAt && d.lostAt >= fromD && d.lostAt < toEnd));
  const pipeline = pipelineSummary([...open, ...closedInRange].map((d) => ({ stage: d.stage, expectedValue: toRupiah(d.expectedValue) })));
  const createdInRange = deals.filter((d) => d.createdAt >= fromD && d.createdAt < toEnd);
  const funnelRows = funnel(createdInRange.map((d) => ({ stage: d.stage, reachedDemo: d.demos.length > 0 })));
  const overdueFollowUps = open
    .filter((d) => d.nextFollowUpOn && dateKeyOfDateColumn(d.nextFollowUpOn) < opts.today)
    .map((d) => ({ id: d.id, title: d.title, school: d.school, due: dateKeyOfDateColumn(d.nextFollowUpOn!) }))
    .sort((a, b) => a.due.localeCompare(b.due));

  // ── Demos ─────────────────────────────────────────────────────────────────────
  const demosDone = demos.filter((d) => d.status === "DONE");
  const demoStats = {
    scheduled: demos.length,
    done: demosDone.length,
    interested: demosDone.filter((d) => d.outcome === "INTERESTED").length,
    participants: demosDone.reduce((s, d) => s + (d.actualParticipants ?? 0), 0),
  };

  // ── Contracts & delivery ──────────────────────────────────────────────────────
  const active = contracts.filter((c) => c.status === "ACTIVE");
  const batchIds = contracts.flatMap((c) => (c.batch ? [c.batch.id] : []));
  const [sessionGroups, attendanceRows] = await Promise.all([
    batchIds.length
      ? db.classSession.groupBy({ by: ["batchId", "status"], where: { batchId: { in: batchIds } }, _count: { _all: true } })
      : Promise.resolve([] as { batchId: string; status: string; _count: { _all: number } }[]),
    batchIds.length
      ? db.attendance.findMany({ where: { session: { batchId: { in: batchIds } } }, select: { status: true, session: { select: { batchId: true } } } })
      : Promise.resolve([] as { status: string; session: { batchId: string } }[]),
  ]);
  const sessionsOf = (batchId: string, status: string) => sessionGroups.find((g) => g.batchId === batchId && g.status === status)?._count._all ?? 0;
  const attendanceOf = (batchId: string) => {
    const rows = attendanceRows.filter((a) => a.session.batchId === batchId);
    return { marked: rows.length, present: rows.filter((a) => a.status === "PRESENT" || a.status === "LATE").length };
  };

  const invoiceTotals = await db.schoolInvoice.groupBy({
    by: ["contractId"],
    where: { ...branch, status: { not: "VOID" }, contractId: { not: null } },
    _sum: { total: true, amountPaid: true },
  });
  const billedOf = (contractId: string) => invoiceTotals.find((g) => g.contractId === contractId)?._sum;

  const contractRows = contracts
    .filter((c) => c.status === "ACTIVE" || c.status === "COMPLETED" || c.status === "TERMINATED")
    .map((c) => {
      const students = c.batch?._count.enrollments ?? 0;
      const value = contractValue({
        pricingModel: c.pricingModel,
        startKey: dateKeyOfDateColumn(c.startDate),
        endKey: dateKeyOfDateColumn(c.endDate),
        pricePerStudent: toRupiah(c.pricePerStudent),
        flatFee: toRupiah(c.flatFee),
        students,
        minStudents: c.minBilledStudents,
      });
      const done = c.batch ? sessionsOf(c.batch.id, "COMPLETED") : 0;
      const cancelled = c.batch ? sessionsOf(c.batch.id, "CANCELLED") : 0;
      const att = c.batch ? attendanceOf(c.batch.id) : { marked: 0, present: 0 };
      const sums = billedOf(c.id);
      return {
        id: c.id,
        number: c.number,
        title: c.title,
        status: c.status,
        school: { id: c.schoolId, name: c.school.name },
        endDate: dateKeyOfDateColumn(c.endDate),
        students,
        value,
        planned: c.plannedSessions ?? 0,
        done,
        cancelled,
        attendanceRate: att.marked ? att.present / att.marked : null,
        invoiced: toRupiah(sums?.total ?? 0),
        collected: toRupiah(sums?.amountPaid ?? 0),
      };
    })
    .sort((a, b) => (a.status === "ACTIVE" ? 0 : 1) - (b.status === "ACTIVE" ? 0 : 1) || b.value - a.value);

  const renewalsDue = active
    .filter((c) => {
      const end = dateKeyOfDateColumn(c.endDate);
      return end >= opts.today && end <= addDaysToKey(opts.today, 60);
    })
    .map((c) => ({ id: c.id, number: c.number, title: c.title, school: { id: c.schoolId, name: c.school.name }, endDate: dateKeyOfDateColumn(c.endDate) }))
    .sort((a, b) => a.endDate.localeCompare(b.endDate));

  const activeRows = contractRows.filter((r) => r.status === "ACTIVE");
  const delivery = {
    activeContracts: active.length,
    activeValue: activeRows.reduce((s, r) => s + r.value, 0),
    students: activeRows.reduce((s, r) => s + r.students, 0),
    sessionsPlanned: activeRows.reduce((s, r) => s + r.planned, 0),
    sessionsDone: activeRows.reduce((s, r) => s + r.done, 0),
    attendanceRate: (() => {
      const marked = attendanceRows.length;
      return marked ? attendanceRows.filter((a) => a.status === "PRESENT" || a.status === "LATE").length / marked : null;
    })(),
    pendingContracts: contracts.filter((c) => c.status === "DRAFT" || c.status === "SENT").length,
  };

  // ── Revenue ───────────────────────────────────────────────────────────────────
  const invoiced = invoicesInRange.reduce((s, i) => s + toRupiah(i.total), 0);
  const revenue = invoicesInRange.reduce((s, i) => s + toRupiah(i.subtotal), 0);
  const collected = paymentsInRange.reduce((s, p) => s + toRupiah(p.amount) + toRupiah(p.withholdingAmount), 0);
  const overdue = aging.buckets.slice(1).reduce((s, b) => s + b.amount, 0);

  // Last 12 months: invoiced vs collected.
  const firstMonth = addMonths(monthStart(opts.today), -11);
  const [monthlyInvoices, monthlyPayments] = await Promise.all([
    db.schoolInvoice.findMany({ where: { ...branch, status: { not: "VOID" }, issueDate: { gte: dateFromKey(firstMonth) } }, select: { issueDate: true, total: true } }),
    db.schoolPayment.findMany({ where: { ...branch, status: "POSTED", paymentDate: { gte: dateFromKey(firstMonth) } }, select: { paymentDate: true, amount: true, withholdingAmount: true } }),
  ]);
  const months = Array.from({ length: 12 }, (_, i) => addMonths(firstMonth, i).slice(0, 7));
  const series = months.map((m) => ({
    month: m,
    invoiced: monthlyInvoices.filter((i) => dateKeyOfDateColumn(i.issueDate).startsWith(m)).reduce((s, i) => s + toRupiah(i.total), 0),
    collected: monthlyPayments
      .filter((p) => dateKeyOfDateColumn(p.paymentDate).startsWith(m))
      .reduce((s, p) => s + toRupiah(p.amount) + toRupiah(p.withholdingAmount), 0),
  }));

  return {
    pipeline,
    funnel: funnelRows,
    overdueFollowUps,
    demoStats,
    upcomingDemos,
    delivery,
    contracts: contractRows,
    renewalsDue,
    revenue: { invoiced, revenue, collected, outstanding: aging.total, overdue, collectionRate: invoiced ? collected / invoiced : null },
    aging,
    series,
  };
}
