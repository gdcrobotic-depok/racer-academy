import { z } from "zod";
import { dateKeySchema, optionalUuid, uuidSchema } from "./common";
import { daysBetweenKeys } from "@/lib/utils/dates";

export const publicBookTrialSchema = z.object({
  bookingToken: z.string().min(10).max(2000),
  slotId: uuidSchema,
});

export const staffBookTrialSchema = z.object({
  leadId: uuidSchema,
  slotId: uuidSchema,
});

export const cancelTrialSchema = z.object({
  bookingId: uuidSchema,
  reason: z.string().trim().min(3, "Give a short reason").max(500),
});

export const rescheduleTrialSchema = z.object({
  bookingId: uuidSchema,
  newSlotId: uuidSchema,
});

const score = z.number().int().min(1).max(5);

export const trialOutcomeSchema = z
  .object({
    bookingId: uuidSchema,
    attended: z.boolean(),
    feedback: z.string().trim().max(2000).optional(),
    recommendedCourseId: optionalUuid,
    skillAssessment: z
      .object({ logic: score, creativity: score, focus: score, motorSkills: score })
      .optional(),
  })
  .refine((v) => !v.attended || (v.feedback?.length ?? 0) >= 5, {
    path: ["feedback"],
    message: "Add a short note for the parent follow-up",
  });
export type TrialOutcomeInput = z.output<typeof trialOutcomeSchema>;

export const MAX_GENERATION_DAYS = 62;

export const generateSlotsSchema = z
  .object({
    branchId: uuidSchema,
    teacherId: uuidSchema,
    roomId: uuidSchema,
    courseId: optionalUuid,
    kitTypeId: optionalUuid,
    fromDate: dateKeySchema,
    toDate: dateKeySchema,
    durationMinutes: z.number().int().min(30).max(180),
    breakMinutes: z.number().int().min(0).max(60),
    capacity: z.number().int().min(1).max(30).optional(),
  })
  .refine((v) => v.toDate >= v.fromDate, { path: ["toDate"], message: "End date must be after start date" })
  .refine((v) => daysBetweenKeys(v.fromDate, v.toDate) <= MAX_GENERATION_DAYS, {
    path: ["toDate"],
    message: `Generate at most ${MAX_GENERATION_DAYS} days at a time`,
  });
export type GenerateSlotsInput = z.output<typeof generateSlotsSchema>;
export type GenerateSlotsFormValues = z.input<typeof generateSlotsSchema>;

export const cancelSlotSchema = z.object({ slotId: uuidSchema });

export const updateSlotSchema = z.object({
  slotId: uuidSchema,
  teacherId: uuidSchema,
  roomId: uuidSchema,
  courseId: optionalUuid,
  kitTypeId: optionalUuid,
  /** Local date in the branch timezone. */
  date: dateKeySchema,
  /** Local start time in the branch timezone. */
  startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM"),
  durationMinutes: z.number().int().min(30).max(180),
  capacity: z.number().int().min(1).max(30),
  isPublished: z.boolean(),
});
export type UpdateSlotInput = z.output<typeof updateSlotSchema>;
export type UpdateSlotFormValues = z.input<typeof updateSlotSchema>;
