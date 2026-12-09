import "server-only";
import type { Db } from "@/lib/db/prisma";
import type { LeadNoteTypeValue, LeadStatusValue } from "@/lib/constants/crm";
import { AppError, Errors } from "@/lib/utils/errors";
import type { PublicLeadInput } from "@/lib/validations/lead";
import { assertTransition } from "./lead-state";

const DEDUPE_WINDOW_DAYS = 90;
const OPEN_STATUSES: LeadStatusValue[] = ["NEW", "TRIAL_BOOKED", "ATTENDED"];

type ActivityType = "STATUS_CHANGE" | "TRIAL_BOOKED" | "TRIAL_RESCHEDULED" | "TRIAL_CANCELLED" | "CONVERTED";

// ── Create ──────────────────────────────────────────────────────────────────────

export interface CreatePublicLeadInput extends Omit<PublicLeadInput, "consent" | "website" | "turnstileToken"> {
  /** Already normalised to E.164. */
  parentPhone: string;
}

/**
 * Creates a lead from the website form. A re-submission for the same child (same branch,
 * phone and child name, still open, within 90 days) returns the existing lead instead of
 * creating a duplicate, and logs the touch on its timeline.
 */
export async function createPublicLead(
  db: Db,
  input: CreatePublicLeadInput,
): Promise<{ leadId: string; status: LeadStatusValue; isDuplicate: boolean }> {
  const branch = await db.branch.findFirst({ where: { id: input.branchId, isActive: true }, select: { id: true } });
  if (!branch) throw Errors.validation("Cabang tidak ditemukan", { branchId: ["Pilih cabang yang tersedia"] });

  if (input.preferredCourseId) {
    const course = await db.course.findFirst({
      where: { id: input.preferredCourseId, isActive: true, isTrialAvailable: true },
      select: { id: true },
    });
    if (!course) throw Errors.validation("Kelas tidak tersedia", { preferredCourseId: ["Pilih kelas yang tersedia"] });
  }

  const existing = await db.lead.findFirst({
    where: {
      branchId: input.branchId,
      parentPhone: input.parentPhone,
      childName: { equals: input.childName, mode: "insensitive" },
      status: { in: OPEN_STATUSES },
      createdAt: { gte: new Date(Date.now() - DEDUPE_WINDOW_DAYS * 86_400_000) },
    },
    select: { id: true, status: true },
    orderBy: { createdAt: "desc" },
  });

  if (existing) {
    await db.leadActivity.create({
      data: { leadId: existing.id, type: "NOTE", content: "Parent submitted the website form again." },
    });
    return { leadId: existing.id, status: existing.status, isDuplicate: true };
  }

  const lead = await db.lead.create({
    data: {
      branchId: input.branchId,
      parentName: input.parentName,
      parentPhone: input.parentPhone,
      parentEmail: input.parentEmail || null,
      childName: input.childName,
      childAge: input.childAge,
      preferredCourseId: input.preferredCourseId ?? null,
      source: "WEBSITE",
      utmSource: input.utmSource,
      utmMedium: input.utmMedium,
      utmCampaign: input.utmCampaign,
      consentAt: new Date(),
      activities: {
        create: { type: "STATUS_CHANGE", toStatus: "NEW", content: "Lead captured from the website form." },
      },
    },
    select: { id: true },
  });

  return { leadId: lead.id, status: "NEW", isDuplicate: false };
}

// ── Status transitions ──────────────────────────────────────────────────────────

export interface TransitionInput {
  leadId: string;
  to: LeadStatusValue;
  actorId: string | null;
  reason?: string;
  activityType?: ActivityType;
}

/**
 * Validates and applies a status change with optimistic concurrency: the update only
 * matches if the status is still what we read, so two staff moving the same card
 * cannot silently overwrite each other.
 */
export async function transitionLead(db: Db, input: TransitionInput) {
  const lead = await db.lead.findUnique({ where: { id: input.leadId }, select: { status: true, branchId: true } });
  if (!lead) throw Errors.notFound("Lead");

  assertTransition(lead.status, input.to);

  const updated = await db.lead.updateMany({
    where: { id: input.leadId, status: lead.status },
    data: {
      status: input.to,
      ...(input.to === "DROPPED" ? { droppedReason: input.reason ?? null } : {}),
      ...(lead.status === "DROPPED" ? { droppedReason: null } : {}),
    },
  });
  if (updated.count === 0) {
    throw new AppError("CONFLICT", "This lead was just updated by someone else. Refresh and try again.");
  }

  await db.leadActivity.create({
    data: {
      leadId: input.leadId,
      type: input.activityType ?? "STATUS_CHANGE",
      fromStatus: lead.status,
      toStatus: input.to,
      content: input.reason,
      actorId: input.actorId,
    },
  });

  return { from: lead.status, to: input.to, branchId: lead.branchId };
}

// ── Activities & assignment ─────────────────────────────────────────────────────

export async function addLeadActivity(
  db: Db,
  input: { leadId: string; type: LeadNoteTypeValue; content: string; actorId: string },
) {
  await db.leadActivity.create({ data: input });
  if (input.type !== "NOTE") {
    await db.lead.update({ where: { id: input.leadId }, data: { lastContactedAt: new Date() } });
  }
}

export async function assignLead(db: Db, leadId: string, assignedToId: string | null) {
  await db.lead.update({ where: { id: leadId }, data: { assignedToId } });
}

export async function getLeadBranchId(db: Db, leadId: string): Promise<string> {
  const lead = await db.lead.findUnique({ where: { id: leadId }, select: { branchId: true } });
  if (!lead) throw Errors.notFound("Lead");
  return lead.branchId;
}

// ── Queries ─────────────────────────────────────────────────────────────────────

type BranchFilter = { branchId?: { in: string[] } };

export async function listLeads(
  db: Db,
  opts: { branchFilter: BranchFilter; q?: string; status?: LeadStatusValue; page: number; pageSize: number },
) {
  const digits = opts.q?.replace(/\D/g, "");
  const where = {
    ...opts.branchFilter,
    ...(opts.status ? { status: opts.status } : {}),
    ...(opts.q
      ? {
          OR: [
            { parentName: { contains: opts.q, mode: "insensitive" as const } },
            { childName: { contains: opts.q, mode: "insensitive" as const } },
            ...(digits && digits.length >= 4 ? [{ parentPhone: { contains: digits.replace(/^0/, "") } }] : []),
          ],
        }
      : {}),
  };

  const [rows, total] = await Promise.all([
    db.lead.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (opts.page - 1) * opts.pageSize,
      take: opts.pageSize,
      select: {
        id: true,
        parentName: true,
        parentPhone: true,
        childName: true,
        childAge: true,
        status: true,
        source: true,
        createdAt: true,
        branch: { select: { code: true } },
        preferredCourse: { select: { name: true } },
        assignedTo: { select: { fullName: true } },
      },
    }),
    db.lead.count({ where }),
  ]);

  return { rows, total };
}

export async function getLeadDetail(db: Db, leadId: string) {
  return db.lead.findUnique({
    where: { id: leadId },
    select: {
      id: true,
      branchId: true,
      parentName: true,
      parentPhone: true,
      parentEmail: true,
      childName: true,
      childAge: true,
      schoolName: true,
      status: true,
      source: true,
      notes: true,
      droppedReason: true,
      convertedStudentId: true,
      utmSource: true,
      utmCampaign: true,
      consentAt: true,
      lastContactedAt: true,
      createdAt: true,
      branch: { select: { name: true, timezone: true } },
      preferredCourse: { select: { id: true, name: true } },
      assignedTo: { select: { id: true, fullName: true } },
      activities: {
        orderBy: { createdAt: "desc" },
        take: 100,
        select: {
          id: true,
          type: true,
          fromStatus: true,
          toStatus: true,
          content: true,
          createdAt: true,
          actor: { select: { fullName: true } },
        },
      },
      trialBookings: {
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          status: true,
          teacherFeedback: true,
          cancelReason: true,
          createdAt: true,
          kit: { select: { serialNumber: true } },
          recommendedCourse: { select: { name: true } },
          slot: {
            select: {
              startsAt: true,
              endsAt: true,
              room: { select: { name: true } },
              course: { select: { name: true } },
              teacher: { select: { user: { select: { fullName: true } } } },
            },
          },
        },
      },
    },
  });
}

const PIPELINE_COLUMN_LIMIT = 50;

export async function getPipeline(db: Db, branchFilter: BranchFilter) {
  const statuses: LeadStatusValue[] = ["NEW", "TRIAL_BOOKED", "ATTENDED", "CONVERTED", "DROPPED"];
  const recentCutoff = new Date(Date.now() - 60 * 86_400_000);

  const [counts, columns] = await Promise.all([
    db.lead.groupBy({ by: ["status"], where: branchFilter, _count: { _all: true } }),
    Promise.all(
      statuses.map((status) =>
        db.lead.findMany({
          // Closed columns only show the last 60 days to keep the board useful.
          where: {
            ...branchFilter,
            status,
            ...(status === "CONVERTED" || status === "DROPPED" ? { updatedAt: { gte: recentCutoff } } : {}),
          },
          orderBy: { updatedAt: "desc" },
          take: PIPELINE_COLUMN_LIMIT,
          select: {
            id: true,
            parentName: true,
            parentPhone: true,
            childName: true,
            childAge: true,
            status: true,
            updatedAt: true,
            branch: { select: { code: true } },
            preferredCourse: { select: { name: true } },
            trialBookings: {
              where: { status: { in: ["BOOKED", "CONFIRMED"] } },
              take: 1,
              select: { slot: { select: { startsAt: true } } },
            },
          },
        }),
      ),
    ),
  ]);

  return statuses.map((status, i) => ({
    status,
    total: counts.find((c) => c.status === status)?._count._all ?? 0,
    leads: columns[i]!,
  }));
}
