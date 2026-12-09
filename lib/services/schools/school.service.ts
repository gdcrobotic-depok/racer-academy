import "server-only";
import type { Db } from "@/lib/db/prisma";
import { DEAL_STAGE_LABEL, type DealStageValue } from "@/lib/constants/schools";
import { dateFromKey, zonedTimeToUtc } from "@/lib/utils/dates";
import { Errors } from "@/lib/utils/errors";
import type { DealInput, DemoInput, SchoolContactInput, SchoolInput } from "@/lib/validations/schools";

/**
 * School CRM: the school master, its contacts, sales opportunities (deals) moving through
 * the pipeline, the activity log and robotics demos. Runs under RLS (branch managers write,
 * managers + finance read).
 */

const STAGE_ORDER: DealStageValue[] = ["NEW", "CONTACTED", "DEMO_SCHEDULED", "DEMO_DONE", "PROPOSAL", "NEGOTIATION", "WON", "LOST"];
const rank = (s: DealStageValue) => STAGE_ORDER.indexOf(s);
const hhmm = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

// ── Schools ─────────────────────────────────────────────────────────────────────

async function nextSchoolCode(tx: Db, branchId: string) {
  const branch = await tx.branch.findUniqueOrThrow({ where: { id: branchId }, select: { code: true } });
  const prefix = `SCH-${branch.code}-`;
  const last = await tx.school.findFirst({ where: { code: { startsWith: prefix } }, orderBy: { code: "desc" }, select: { code: true } });
  const n = last ? Number(last.code.slice(prefix.length)) + 1 : 1;
  return `${prefix}${String(n).padStart(4, "0")}`;
}

export async function saveSchool(tx: Db, input: SchoolInput, actorId: string) {
  const data = {
    name: input.name,
    level: input.level,
    address: input.address ?? null,
    city: input.city ?? null,
    phone: input.phone ?? null,
    email: input.email ?? null,
    npwp: input.npwp ?? null,
    studentPopulation: input.studentPopulation ?? null,
    ownerId: input.ownerId ?? null,
    notes: input.notes ?? null,
    isActive: input.isActive,
  };
  if (input.schoolId) {
    const existing = await tx.school.findUnique({ where: { id: input.schoolId }, select: { branchId: true } });
    if (!existing) throw Errors.notFound("School");
    if (existing.branchId !== input.branchId) throw Errors.validation("A school can't move to another branch.", { branchId: ["Fixed"] });
    return tx.school.update({ where: { id: input.schoolId }, data, select: { id: true, code: true } });
  }
  const dup = await tx.school.findFirst({ where: { branchId: input.branchId, name: { equals: input.name, mode: "insensitive" } }, select: { code: true } });
  if (dup) throw Errors.conflict(`This school already exists (${dup.code}).`);
  const school = await tx.school.create({
    data: { ...data, branchId: input.branchId, code: await nextSchoolCode(tx, input.branchId), ownerId: input.ownerId ?? actorId },
    select: { id: true, code: true },
  });
  return school;
}

export async function saveSchoolContact(tx: Db, input: SchoolContactInput) {
  const data = {
    fullName: input.fullName,
    position: input.position ?? null,
    phone: input.phone ?? null,
    email: input.email ?? null,
    isPrimary: input.isPrimary,
    isBilling: input.isBilling,
  };
  if (input.isPrimary) await tx.schoolContact.updateMany({ where: { schoolId: input.schoolId, isPrimary: true }, data: { isPrimary: false } });
  if (input.isBilling) await tx.schoolContact.updateMany({ where: { schoolId: input.schoolId, isBilling: true }, data: { isBilling: false } });
  if (input.contactId) {
    const res = await tx.schoolContact.updateMany({ where: { id: input.contactId, schoolId: input.schoolId }, data });
    if (res.count === 0) throw Errors.notFound("Contact");
    return { id: input.contactId };
  }
  return tx.schoolContact.create({ data: { ...data, schoolId: input.schoolId }, select: { id: true } });
}

export async function deleteSchoolContact(tx: Db, contactId: string) {
  await tx.schoolContact.delete({ where: { id: contactId } });
}

export async function listSchools(db: Db, opts: { branchIds?: string[]; q?: string; includeInactive?: boolean }) {
  const rows = await db.school.findMany({
    where: {
      ...(opts.branchIds ? { branchId: { in: opts.branchIds } } : {}),
      ...(opts.includeInactive ? {} : { isActive: true }),
      ...(opts.q ? { OR: [{ name: { contains: opts.q, mode: "insensitive" } }, { city: { contains: opts.q, mode: "insensitive" } }, { code: { contains: opts.q, mode: "insensitive" } }] } : {}),
    },
    orderBy: { name: "asc" },
    take: 500,
    select: {
      id: true,
      code: true,
      name: true,
      level: true,
      city: true,
      isActive: true,
      branch: { select: { code: true } },
      owner: { select: { fullName: true } },
      contacts: { where: { isPrimary: true }, take: 1, select: { fullName: true, position: true, phone: true } },
      deals: { where: { stage: { notIn: ["WON", "LOST"] } }, select: { stage: true, expectedValue: true, nextFollowUpOn: true } },
      contracts: { where: { status: "ACTIVE" }, select: { id: true } },
      invoices: { where: { status: { in: ["OPEN", "PARTIALLY_PAID"] } }, select: { total: true, amountPaid: true } },
    },
  });
  return rows;
}

export async function getSchool(db: Db, schoolId: string) {
  return db.school.findUnique({
    where: { id: schoolId },
    select: {
      id: true,
      code: true,
      name: true,
      level: true,
      address: true,
      city: true,
      phone: true,
      email: true,
      npwp: true,
      studentPopulation: true,
      notes: true,
      isActive: true,
      branchId: true,
      ownerId: true,
      branch: { select: { name: true, code: true, timezone: true } },
      owner: { select: { fullName: true } },
      contacts: { orderBy: [{ isPrimary: "desc" }, { fullName: "asc" }] },
      deals: {
        orderBy: [{ createdAt: "desc" }],
        select: {
          id: true,
          title: true,
          stage: true,
          expectedStudents: true,
          expectedValue: true,
          expectedStartDate: true,
          nextStep: true,
          nextFollowUpOn: true,
          lostReason: true,
          stageChangedAt: true,
          courseId: true,
          ownerId: true,
          course: { select: { name: true } },
          owner: { select: { fullName: true } },
        },
      },
      activities: {
        orderBy: { occurredAt: "desc" },
        take: 50,
        select: { id: true, type: true, summary: true, occurredAt: true, actor: { select: { fullName: true } }, deal: { select: { title: true } } },
      },
      demos: {
        orderBy: { scheduledAt: "desc" },
        select: {
          id: true,
          scheduledAt: true,
          durationMinutes: true,
          status: true,
          outcome: true,
          location: true,
          audience: true,
          expectedParticipants: true,
          actualParticipants: true,
          kitsNote: true,
          feedback: true,
          dealId: true,
          teacher: { select: { user: { select: { fullName: true } } } },
        },
      },
      contracts: {
        orderBy: { startDate: "desc" },
        select: { id: true, number: true, title: true, status: true, startDate: true, endDate: true, pricingModel: true, academicYear: true, termLabel: true },
      },
    },
  });
}

// ── Deals (pipeline) ────────────────────────────────────────────────────────────

export async function saveDeal(tx: Db, input: DealInput, actorId: string) {
  const data = {
    title: input.title,
    courseId: input.courseId ?? null,
    expectedStudents: input.expectedStudents ?? null,
    expectedValue: input.expectedValue,
    expectedStartDate: input.expectedStartDate ? dateFromKey(input.expectedStartDate) : null,
    ownerId: input.ownerId ?? null,
    nextStep: input.nextStep ?? null,
    nextFollowUpOn: input.nextFollowUpOn ? dateFromKey(input.nextFollowUpOn) : null,
  };
  if (input.dealId) {
    const res = await tx.schoolDeal.updateMany({ where: { id: input.dealId, schoolId: input.schoolId }, data });
    if (res.count === 0) throw Errors.notFound("Opportunity");
    return { id: input.dealId };
  }
  const deal = await tx.schoolDeal.create({ data: { ...data, schoolId: input.schoolId, ownerId: input.ownerId ?? actorId }, select: { id: true } });
  await tx.schoolActivity.create({ data: { schoolId: input.schoolId, dealId: deal.id, type: "STAGE_CHANGE", summary: `Opportunity opened: ${input.title}`, actorId } });
  return deal;
}

export async function moveDealStage(tx: Db, input: { dealId: string; stage: DealStageValue; lostReason?: string; note?: string; actorId: string }) {
  const deal = await tx.schoolDeal.findUnique({ where: { id: input.dealId }, select: { schoolId: true, stage: true, title: true } });
  if (!deal) throw Errors.notFound("Opportunity");
  if (deal.stage === input.stage) return;
  const now = new Date();
  await tx.schoolDeal.update({
    where: { id: input.dealId },
    data: {
      stage: input.stage,
      stageChangedAt: now,
      wonAt: input.stage === "WON" ? now : null,
      lostAt: input.stage === "LOST" ? now : null,
      lostReason: input.stage === "LOST" ? (input.lostReason ?? null) : null,
    },
  });
  await tx.schoolActivity.create({
    data: {
      schoolId: deal.schoolId,
      dealId: input.dealId,
      type: "STAGE_CHANGE",
      summary: `${deal.title}: ${DEAL_STAGE_LABEL[deal.stage]} → ${DEAL_STAGE_LABEL[input.stage]}${input.lostReason ? ` (${input.lostReason})` : ""}${input.note ? ` — ${input.note}` : ""}`,
      actorId: input.actorId,
    },
  });
}

/** Moves a deal forward to `stage` only if it is behind it (never backwards, never out of WON/LOST). */
export async function advanceDeal(tx: Db, dealId: string | null | undefined, stage: DealStageValue, actorId: string) {
  if (!dealId) return;
  const deal = await tx.schoolDeal.findUnique({ where: { id: dealId }, select: { stage: true } });
  if (!deal || deal.stage === "WON" || deal.stage === "LOST" || rank(deal.stage) >= rank(stage)) return;
  await moveDealStage(tx, { dealId, stage, actorId });
}

export async function logSchoolActivity(
  tx: Db,
  input: { schoolId: string; dealId?: string; type: "NOTE" | "CALL" | "MEETING" | "WHATSAPP" | "EMAIL"; summary: string; followUpOn?: string; actorId: string },
) {
  await tx.schoolActivity.create({
    data: { schoolId: input.schoolId, dealId: input.dealId ?? null, type: input.type, summary: input.summary, actorId: input.actorId },
  });
  if (input.dealId) {
    await tx.schoolDeal.updateMany({
      where: { id: input.dealId },
      data: { ...(input.followUpOn ? { nextFollowUpOn: dateFromKey(input.followUpOn) } : {}) },
    });
    if (input.type !== "NOTE") await advanceDeal(tx, input.dealId, "CONTACTED", input.actorId);
  }
}

export async function listDeals(db: Db, opts: { branchIds?: string[]; includeClosed?: boolean }) {
  return db.schoolDeal.findMany({
    where: {
      ...(opts.branchIds ? { school: { branchId: { in: opts.branchIds } } } : {}),
      ...(opts.includeClosed ? {} : { OR: [{ stage: { notIn: ["WON", "LOST"] } }, { stageChangedAt: { gte: new Date(Date.now() - 90 * 86_400_000) } }] }),
    },
    orderBy: [{ nextFollowUpOn: { sort: "asc", nulls: "last" } }, { updatedAt: "desc" }],
    take: 500,
    select: {
      id: true,
      title: true,
      stage: true,
      expectedStudents: true,
      expectedValue: true,
      expectedStartDate: true,
      nextStep: true,
      nextFollowUpOn: true,
      stageChangedAt: true,
      school: { select: { id: true, name: true, code: true, branch: { select: { code: true } } } },
      owner: { select: { fullName: true } },
      course: { select: { name: true } },
    },
  });
}

// ── Demos ───────────────────────────────────────────────────────────────────────

export async function saveDemo(tx: Db, input: DemoInput, actorId: string) {
  const school = await tx.school.findUnique({ where: { id: input.schoolId }, select: { branchId: true, name: true, branch: { select: { timezone: true } } } });
  if (!school) throw Errors.notFound("School");
  if (input.dealId) {
    const deal = await tx.schoolDeal.findFirst({ where: { id: input.dealId, schoolId: input.schoolId }, select: { id: true } });
    if (!deal) throw Errors.validation("That opportunity belongs to another school", { dealId: ["Mismatch"] });
  }
  const scheduledAt = zonedTimeToUtc(input.date, hhmm(input.time), school.branch.timezone);
  const endsAt = new Date(scheduledAt.getTime() + input.durationMinutes * 60_000);

  if (input.teacherId) {
    // A demo is off-site: the teacher must not be in a class or trial at the same time.
    const busy = await tx.classSession.findFirst({
      where: { teacherId: input.teacherId, status: { not: "CANCELLED" }, startsAt: { lt: endsAt }, endsAt: { gt: scheduledAt } },
      select: { startsAt: true },
    });
    if (busy) throw Errors.conflict("The teacher has a class at that time.");
  }

  const data = {
    dealId: input.dealId ?? null,
    scheduledAt,
    durationMinutes: input.durationMinutes,
    teacherId: input.teacherId ?? null,
    location: input.location ?? null,
    audience: input.audience ?? null,
    expectedParticipants: input.expectedParticipants ?? null,
    kitsNote: input.kitsNote ?? null,
  };
  if (input.demoId) {
    const res = await tx.schoolDemo.updateMany({ where: { id: input.demoId, schoolId: input.schoolId, status: "SCHEDULED" }, data });
    if (res.count === 0) throw Errors.conflict("Only scheduled demos can be changed.");
    return { id: input.demoId };
  }
  const demo = await tx.schoolDemo.create({ data: { ...data, schoolId: input.schoolId, branchId: school.branchId }, select: { id: true } });
  await tx.schoolActivity.create({
    data: { schoolId: input.schoolId, dealId: input.dealId ?? null, type: "DEMO", summary: `Demo scheduled for ${input.date} ${input.time}${input.audience ? ` (${input.audience})` : ""}`, actorId },
  });
  await advanceDeal(tx, input.dealId, "DEMO_SCHEDULED", actorId);
  return demo;
}

export async function recordDemoResult(
  tx: Db,
  input: { demoId: string; status: "DONE" | "CANCELLED" | "NO_SHOW"; outcome?: "INTERESTED" | "NEEDS_FOLLOW_UP" | "NOT_INTERESTED"; actualParticipants?: number; feedback?: string; actorId: string },
) {
  const demo = await tx.schoolDemo.findUnique({ where: { id: input.demoId }, select: { schoolId: true, dealId: true, status: true } });
  if (!demo) throw Errors.notFound("Demo");
  await tx.schoolDemo.update({
    where: { id: input.demoId },
    data: {
      status: input.status,
      outcome: input.status === "DONE" ? (input.outcome ?? null) : null,
      actualParticipants: input.actualParticipants ?? null,
      feedback: input.feedback ?? null,
    },
  });
  await tx.schoolActivity.create({
    data: {
      schoolId: demo.schoolId,
      dealId: demo.dealId,
      type: "DEMO",
      summary: `Demo ${input.status === "DONE" ? `held${input.actualParticipants ? ` with ${input.actualParticipants} participants` : ""}: ${input.outcome?.toLowerCase().replace(/_/g, " ")}` : input.status.toLowerCase().replace("_", "-")}${input.feedback ? ` — ${input.feedback}` : ""}`,
      actorId: input.actorId,
    },
  });
  if (input.status === "DONE") await advanceDeal(tx, demo.dealId, "DEMO_DONE", input.actorId);
}

export async function listDemos(db: Db, opts: { branchIds?: string[]; from: Date; to: Date }) {
  return db.schoolDemo.findMany({
    where: { ...(opts.branchIds ? { branchId: { in: opts.branchIds } } : {}), scheduledAt: { gte: opts.from, lt: opts.to } },
    orderBy: { scheduledAt: "asc" },
    take: 300,
    select: {
      id: true,
      scheduledAt: true,
      durationMinutes: true,
      status: true,
      outcome: true,
      location: true,
      audience: true,
      expectedParticipants: true,
      actualParticipants: true,
      feedback: true,
      school: { select: { id: true, name: true } },
      branch: { select: { code: true, timezone: true } },
      deal: { select: { title: true } },
      teacher: { select: { user: { select: { fullName: true } } } },
    },
  });
}
