import { z } from "zod";
import { ATTENDANCE_STATUSES } from "@/lib/constants/operations";
import { optionalUuid, uuidSchema } from "./common";

export const sessionIdSchema = z.object({ sessionId: uuidSchema });

export const markAttendanceSchema = z.object({
  sessionId: uuidSchema,
  studentId: uuidSchema,
  status: z.enum(ATTENDANCE_STATUSES),
});

export const setSessionLessonSchema = z.object({
  sessionId: uuidSchema,
  lessonId: optionalUuid,
});

export const qrCheckInSchema = z.object({
  token: z.string().min(10).max(2000),
  studentId: uuidSchema,
});

const WEAK_PINS = new Set(["123456", "654321", "000000", "111111", "121212", "112233", "123123"]);

export const pinSchema = z
  .object({
    pin: z.string().regex(/^\d{6}$/, "PIN must be exactly 6 digits"),
    confirm: z.string(),
  })
  .refine((v) => v.pin === v.confirm, { path: ["confirm"], message: "PINs do not match" })
  .refine((v) => !WEAK_PINS.has(v.pin) && !/^(\d)\1{5}$/.test(v.pin), {
    path: ["pin"],
    message: "This PIN is too easy to guess",
  });

export const kioskLoginSchema = z.object({
  branchCode: z.string().trim().min(2).max(10),
  employeeCode: z.string().trim().min(2).max(20),
  pin: z.string().regex(/^\d{6}$/, "6 digits"),
});

export const kioskMarkSchema = z.object({
  kioskToken: z.string().min(10).max(2000),
  sessionId: uuidSchema,
  studentId: uuidSchema,
  status: z.enum(ATTENDANCE_STATUSES),
});
