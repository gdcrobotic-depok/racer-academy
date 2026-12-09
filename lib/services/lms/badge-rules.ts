import { badgeCriteriaSchema, type BadgeCriteria } from "@/lib/validations/lms";

/** Aggregates a badge rule can be evaluated against. Pure data — easy to unit test. */
export interface StudentStats {
  lessonsByCourse: Record<string, number>;
  lessonsTotal: number;
  projects: { category: string; score: number | null; maxScore: number }[];
  sessionsAttended: number;
  milestonesByCourse: Record<string, number>;
  milestonesTotal: number;
}

export function parseCriteria(raw: unknown): BadgeCriteria | null {
  const parsed = badgeCriteriaSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

/** `badgeCourseId` scopes lesson/milestone rules when the rule itself names no course. */
export function meetsCriteria(criteria: BadgeCriteria, stats: StudentStats, badgeCourseId?: string | null): boolean {
  switch (criteria.type) {
    case "lessons_completed": {
      const courseId = criteria.courseId ?? badgeCourseId;
      const count = courseId ? (stats.lessonsByCourse[courseId] ?? 0) : stats.lessonsTotal;
      return count >= criteria.min;
    }
    case "projects_completed": {
      const count = stats.projects.filter(
        (p) =>
          (!criteria.category || p.category === criteria.category) &&
          (criteria.minScore === undefined || (p.score ?? 0) >= criteria.minScore),
      ).length;
      return count >= criteria.min;
    }
    case "sessions_attended":
      return stats.sessionsAttended >= criteria.min;
    case "milestones_achieved": {
      const courseId = criteria.courseId ?? badgeCourseId;
      const count = courseId ? (stats.milestonesByCourse[courseId] ?? 0) : stats.milestonesTotal;
      return count >= criteria.min;
    }
  }
}
