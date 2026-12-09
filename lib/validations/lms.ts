import { z } from "zod";
import { PROGRESS_STATUSES, SKILL_CATEGORIES } from "@/lib/constants/operations";
import { uuidSchema } from "./common";

export const lessonProgressSchema = z.object({
  studentId: uuidSchema,
  lessonId: uuidSchema,
  status: z.enum(PROGRESS_STATUSES),
  note: z.string().trim().max(1000).optional(),
});

export const recordProjectSchema = z.object({
  studentId: uuidSchema,
  projectId: uuidSchema,
  status: z.enum(["COMPLETED", "NEEDS_REVISION"]),
  score: z.number({ error: "Enter a score" }).int().min(0).max(1000),
  workUrl: z.union([z.literal(""), z.url("Must be a link")]).optional(),
  feedback: z.string().trim().max(2000).optional(),
});
export type RecordProjectInput = z.output<typeof recordProjectSchema>;

export const awardBadgeSchema = z.object({
  studentId: uuidSchema,
  badgeId: uuidSchema,
  note: z.string().trim().max(500).optional(),
});

export const verifyMilestoneSchema = z.object({
  studentId: uuidSchema,
  milestoneId: uuidSchema,
});

/** Machine-evaluable badge rules stored in badges.criteria. */
export const badgeCriteriaSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("lessons_completed"), min: z.number().int().min(1), courseId: z.uuid().optional() }),
  z.object({
    type: z.literal("projects_completed"),
    min: z.number().int().min(1),
    category: z.enum(SKILL_CATEGORIES).optional(),
    minScore: z.number().min(0).optional(),
  }),
  z.object({ type: z.literal("sessions_attended"), min: z.number().int().min(1) }),
  z.object({ type: z.literal("milestones_achieved"), min: z.number().int().min(1), courseId: z.uuid().optional() }),
]);
export type BadgeCriteria = z.output<typeof badgeCriteriaSchema>;
