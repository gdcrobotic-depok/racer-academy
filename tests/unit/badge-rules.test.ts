import { describe, expect, it } from "vitest";
import { meetsCriteria, parseCriteria, type StudentStats } from "@/lib/services/lms/badge-rules";

const COURSE_A = "6f1c4e0a-1111-4aaa-8aaa-000000000001";
const COURSE_B = "6f1c4e0a-1111-4aaa-8aaa-000000000002";

const stats: StudentStats = {
  lessonsByCourse: { [COURSE_A]: 5, [COURSE_B]: 2 },
  lessonsTotal: 7,
  projects: [
    { category: "BLOCK_CODING", score: 90, maxScore: 100 },
    { category: "BLOCK_CODING", score: 60, maxScore: 100 },
    { category: "ROBOTIC_ASSEMBLY", score: 75, maxScore: 100 },
  ],
  sessionsAttended: 9,
  milestonesByCourse: { [COURSE_A]: 1 },
  milestonesTotal: 1,
};

describe("parseCriteria", () => {
  it("accepts known rule shapes", () => {
    expect(parseCriteria({ type: "sessions_attended", min: 10 })).toEqual({ type: "sessions_attended", min: 10 });
  });

  it("rejects unknown or malformed rules instead of throwing", () => {
    expect(parseCriteria({ type: "vibes", min: 1 })).toBeNull();
    expect(parseCriteria({ type: "sessions_attended" })).toBeNull();
    expect(parseCriteria(null)).toBeNull();
  });
});

describe("meetsCriteria", () => {
  it("counts attendance", () => {
    expect(meetsCriteria({ type: "sessions_attended", min: 9 }, stats)).toBe(true);
    expect(meetsCriteria({ type: "sessions_attended", min: 10 }, stats)).toBe(false);
  });

  it("counts lessons overall, per rule course, or per badge course", () => {
    expect(meetsCriteria({ type: "lessons_completed", min: 7 }, stats)).toBe(true);
    expect(meetsCriteria({ type: "lessons_completed", min: 3, courseId: COURSE_B }, stats)).toBe(false);
    expect(meetsCriteria({ type: "lessons_completed", min: 5 }, stats, COURSE_A)).toBe(true);
    expect(meetsCriteria({ type: "lessons_completed", min: 5 }, stats, COURSE_B)).toBe(false);
  });

  it("filters projects by category and minimum score", () => {
    expect(meetsCriteria({ type: "projects_completed", min: 2, category: "BLOCK_CODING" }, stats)).toBe(true);
    expect(meetsCriteria({ type: "projects_completed", min: 2, category: "BLOCK_CODING", minScore: 70 }, stats)).toBe(false);
    expect(meetsCriteria({ type: "projects_completed", min: 2, minScore: 70 }, stats)).toBe(true);
  });

  it("counts milestones", () => {
    expect(meetsCriteria({ type: "milestones_achieved", min: 1, courseId: COURSE_A }, stats)).toBe(true);
    expect(meetsCriteria({ type: "milestones_achieved", min: 1 }, stats, COURSE_B)).toBe(false);
  });
});
