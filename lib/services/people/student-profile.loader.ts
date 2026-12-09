import "server-only";
import type { Db } from "@/lib/db/prisma";
import { getCourseProgress, getStudentDetail } from "./student.service";

/** Everything the student profile page needs, in one RLS-scoped call. */
export async function loadStudentProfile(db: Db, studentId: string) {
  const student = await getStudentDetail(db, studentId);
  if (!student) return null;

  const activeCourseIds = [
    ...new Set(
      student.enrollments.filter((e) => e.status === "ACTIVE" || e.status === "PAUSED").map((e) => e.batch.course.id),
    ),
  ];
  const [progress, badges] = await Promise.all([
    getCourseProgress(db, studentId, activeCourseIds),
    db.badge.findMany({
      where: { isActive: true },
      orderBy: [{ category: "asc" }, { tier: "asc" }],
      select: { id: true, name: true, category: true, tier: true },
    }),
  ]);

  const ownedBadgeIds = new Set(
    (
      await db.studentBadge.findMany({ where: { studentId }, select: { badgeId: true } })
    ).map((b) => b.badgeId),
  );

  return { student, progress, awardableBadges: badges.filter((b) => !ownedBadgeIds.has(b.id)) };
}

export type StudentProfileData = NonNullable<Awaited<ReturnType<typeof loadStudentProfile>>>;
