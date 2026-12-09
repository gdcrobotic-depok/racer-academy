import { z } from "zod";
import { dateKeySchema, optionalUuid, uuidSchema } from "./common";

const timeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM");

export const scheduleRuleSchema = z
  .object({
    dayOfWeek: z.number().int().min(0).max(6),
    startTime: timeSchema,
    endTime: timeSchema,
    roomId: optionalUuid,
  })
  .refine((r) => r.endTime > r.startTime, { path: ["endTime"], message: "Must end after it starts" });

export const createBatchSchema = z
  .object({
    branchId: uuidSchema,
    courseId: uuidSchema,
    primaryTeacherId: uuidSchema,
    defaultRoomId: uuidSchema,
    name: z.string().trim().min(3, "At least 3 characters").max(100),
    capacity: z.number({ error: "Required" }).int().min(1).max(30),
    startDate: dateKeySchema,
    endDate: z.union([z.literal(""), dateKeySchema]).optional(),
    schedules: z.array(scheduleRuleSchema).min(1, "Add at least one weekly time").max(7),
    generateWeeks: z.number().int().min(0).max(26),
  })
  .refine((v) => !v.endDate || v.endDate >= v.startDate, { path: ["endDate"], message: "Ends before it starts" });
export type CreateBatchInput = z.output<typeof createBatchSchema>;
export type CreateBatchFormValues = z.input<typeof createBatchSchema>;

export const generateSessionsSchema = z.object({
  batchId: uuidSchema,
  weeks: z.number().int().min(1).max(26),
});

export const enrollStudentSchema = z.object({
  batchId: uuidSchema,
  studentId: uuidSchema,
  startDate: dateKeySchema,
});

export const withdrawEnrollmentSchema = z.object({
  enrollmentId: uuidSchema,
  reason: z.string().trim().min(3, "Give a short reason").max(500),
});

export const cancelSessionSchema = z.object({
  sessionId: uuidSchema,
  reason: z.string().trim().min(3, "Give a short reason").max(500),
});
