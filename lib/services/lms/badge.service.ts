import "server-only";
import type { Db } from "@/lib/db/prisma";
import { Prisma } from "@/lib/generated/prisma/client";
import { AppError, Errors } from "@/lib/utils/errors";
import { enqueueNotifications } from "@/lib/services/notifications/outbox.service";
import type { EnqueueInput } from "@/lib/services/notifications/types";
import { meetsCriteria, parseCriteria, type StudentStats } from "./badge-rules";

export interface BadgeAward {
  studentId: string;
  badgeId: string;
  badgeName: string;
}

async function loadStats(db: Db, studentId: string): Promise<StudentStats> {
  const [lessons, projects, sessionsAttended, milestones] = await Promise.all([
    db.lessonProgress.findMany({
      where: { studentId, status: "COMPLETED" },
      select: { lesson: { select: { module: { select: { courseId: true } } } } },
    }),
    db.projectSubmission.findMany({
      where: { studentId, status: "COMPLETED" },
      select: { score: true, project: { select: { skillCategory: true, maxScore: true } } },
    }),
    db.attendance.count({ where: { studentId, status: { in: ["PRESENT", "LATE"] } } }),
    db.studentMilestone.findMany({ where: { studentId }, select: { milestone: { select: { courseId: true } } } }),
  ]);

  const lessonsByCourse: Record<string, number> = {};
  for (const l of lessons) {
    const c = l.lesson.module.courseId;
    lessonsByCourse[c] = (lessonsByCourse[c] ?? 0) + 1;
  }
  const milestonesByCourse: Record<string, number> = {};
  for (const m of milestones) {
    milestonesByCourse[m.milestone.courseId] = (milestonesByCourse[m.milestone.courseId] ?? 0) + 1;
  }

  return {
    lessonsByCourse,
    lessonsTotal: lessons.length,
    projects: projects.map((p) => ({ category: p.project.skillCategory, score: p.score, maxScore: p.project.maxScore })),
    sessionsAttended,
    milestonesByCourse,
    milestonesTotal: milestones.length,
  };
}

/**
 * Awards every rule-based badge the students now qualify for. Idempotent
 * (unique student+badge, skipDuplicates). Returns only newly granted badges.
 */
export async function evaluateBadges(db: Db, studentIds: string[]): Promise<BadgeAward[]> {
  if (studentIds.length === 0) return [];

  const badges = await db.badge.findMany({
    where: { isActive: true, criteria: { not: Prisma.DbNull } },
    select: { id: true, name: true, courseId: true, criteria: true },
  });
  const rules = badges.flatMap((b) => {
    const criteria = parseCriteria(b.criteria);
    return criteria ? [{ ...b, criteria }] : [];
  });
  if (rules.length === 0) return [];

  const owned = await db.studentBadge.findMany({
    where: { studentId: { in: studentIds } },
    select: { studentId: true, badgeId: true },
  });
  const has = new Set(owned.map((o) => `${o.studentId}:${o.badgeId}`));

  const awards: BadgeAward[] = [];
  for (const studentId of studentIds) {
    const pending = rules.filter((r) => !has.has(`${studentId}:${r.id}`));
    if (pending.length === 0) continue;
    const stats = await loadStats(db, studentId);
    for (const r of pending) {
      if (meetsCriteria(r.criteria, stats, r.courseId)) awards.push({ studentId, badgeId: r.id, badgeName: r.name });
    }
  }
  if (awards.length === 0) return [];

  await db.studentBadge.createMany({
    data: awards.map((a) => ({ studentId: a.studentId, badgeId: a.badgeId, note: "Awarded automatically" })),
    skipDuplicates: true,
  });
  return awards;
}

export async function awardBadge(
  db: Db,
  input: { studentId: string; badgeId: string; awardedById: string; note?: string },
): Promise<BadgeAward> {
  const badge = await db.badge.findFirst({ where: { id: input.badgeId, isActive: true }, select: { name: true } });
  if (!badge) throw Errors.notFound("Badge");
  try {
    await db.studentBadge.create({
      data: { studentId: input.studentId, badgeId: input.badgeId, awardedById: input.awardedById, note: input.note },
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new AppError("CONFLICT", "The student already has this badge.");
    }
    throw error;
  }
  return { studentId: input.studentId, badgeId: input.badgeId, badgeName: badge.name };
}

/** WhatsApp the primary guardian about each new badge (respecting opt-in). */
export async function notifyBadgeAwards(db: Db, awards: BadgeAward[]) {
  if (awards.length === 0) return;

  const links = await db.studentGuardian.findMany({
    where: { studentId: { in: [...new Set(awards.map((a) => a.studentId))] }, isPrimary: true },
    select: {
      studentId: true,
      student: { select: { fullName: true, branchId: true } },
      guardian: { select: { fullName: true, phone: true, whatsappOptIn: true } },
    },
  });
  const byStudent = new Map(links.map((l) => [l.studentId, l]));

  const jobs: EnqueueInput[] = [];
  for (const a of awards) {
    const link = byStudent.get(a.studentId);
    if (!link?.guardian.whatsappOptIn) continue;
    jobs.push({
      event: "BADGE_AWARDED",
      channel: "WHATSAPP",
      recipient: link.guardian.phone,
      payload: { parentName: link.guardian.fullName, childName: link.student.fullName, badgeName: a.badgeName },
      dedupeKey: `badge:${a.studentId}:${a.badgeId}`,
      branchId: link.student.branchId,
      entityType: "Student",
      entityId: a.studentId,
    });
  }
  await enqueueNotifications(db, jobs);
}
