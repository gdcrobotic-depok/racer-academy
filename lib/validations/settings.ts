import { z } from "zod";
import { COURSE_TRACKS, ROLE_BRANCH_RULE, STAFF_ROLES, TIMEZONES, WHATSAPP_BODY_MAX } from "@/lib/constants/settings";
import { hhmmToMinutes } from "@/lib/constants/operations";
import { isValidPhone } from "@/lib/utils/phone";
import { optionalEmail, optionalUuid, uuidSchema } from "./common";

const optionalText = (max: number) => z.string().trim().max(max).optional();

// ── Branches & rooms ────────────────────────────────────────────────────────────

export const branchSchema = z.object({
  branchId: optionalUuid,
  /** Only used on create — the code is printed on invoices and in kiosk URLs, so it never changes. */
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{2,10}$/, "2–10 letters, digits or dashes").optional(),
  name: z.string().trim().min(2).max(100),
  city: optionalText(80),
  address: optionalText(300),
  phone: z
    .union([z.literal(""), z.string().trim().refine(isValidPhone, "Invalid phone")])
    .optional(),
  email: optionalEmail,
  timezone: z.enum(TIMEZONES.map((t) => t.value) as [string, ...string[]]),
  isActive: z.boolean(),
}).refine((v) => v.branchId || v.code, { path: ["code"], message: "Code is required" });
export type BranchInput = z.output<typeof branchSchema>;
export type BranchFormValues = z.input<typeof branchSchema>;

export const roomSchema = z.object({
  roomId: optionalUuid,
  branchId: uuidSchema,
  name: z.string().trim().min(1).max(60),
  capacity: z.number({ error: "Required" }).int().min(1).max(60),
  isActive: z.boolean(),
});
export type RoomInput = z.output<typeof roomSchema>;

// ── Users & roles ───────────────────────────────────────────────────────────────

const grantSchema = z
  .object({ role: z.enum(STAFF_ROLES), branchId: optionalUuid })
  .superRefine((g, ctx) => {
    const rule = ROLE_BRANCH_RULE[g.role];
    if (rule === "required" && !g.branchId) ctx.addIssue({ code: "custom", path: ["branchId"], message: "Pick a branch for this role" });
    if (rule === "none" && g.branchId) ctx.addIssue({ code: "custom", path: ["branchId"], message: "This role covers all branches" });
  });
export type RoleGrantInput = z.output<typeof grantSchema>;

export const inviteStaffSchema = z.object({
  email: z.email("Valid email required").transform((e) => e.toLowerCase()),
  fullName: z.string().trim().min(2).max(100),
  grants: z.array(grantSchema).min(1, "Give at least one role").max(20),
});
export type InviteStaffInput = z.output<typeof inviteStaffSchema>;

/** Admin-chosen passwords: long enough to be safe to hand over, short enough to type. */
export const adminPasswordSchema = z
  .string()
  .min(10, "At least 10 characters")
  .max(72, "At most 72 characters")
  .refine((p) => /[a-zA-Z]/.test(p) && /\d/.test(p), "Use letters and digits");

export const createUserSchema = z.object({
  email: z.email("Valid email required").transform((e) => e.toLowerCase()),
  fullName: z.string().trim().min(2).max(100),
  grants: z.array(grantSchema).min(1, "Give at least one role").max(20),
  password: adminPasswordSchema,
  mustChangePassword: z.boolean(),
});
export type CreateUserInput = z.output<typeof createUserSchema>;

export const resetPasswordSchema = z.object({
  userId: uuidSchema,
  password: adminPasswordSchema,
  mustChangePassword: z.boolean(),
});

export const grantRoleSchema = z.object({ userId: uuidSchema }).and(grantSchema);
export const revokeRoleSchema = z.object({ roleId: uuidSchema });
export const userActiveSchema = z.object({ userId: uuidSchema, active: z.boolean() });
export const userIdSchema = z.object({ userId: uuidSchema });

// ── Teachers ────────────────────────────────────────────────────────────────────

export const teacherSchema = z.object({
  teacherId: optionalUuid,
  userId: uuidSchema,
  employeeCode: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{2,20}$/, "2–20 letters, digits or dashes"),
  maxStudentsPerSlot: z.number({ error: "Required" }).int().min(1).max(30),
  specialties: z.array(z.enum(COURSE_TRACKS)).max(COURSE_TRACKS.length),
  hourlyRate: z.number().int().min(0).max(100_000_000).optional(),
  branchIds: z.array(uuidSchema).min(1, "Teaches at least one branch"),
  isActive: z.boolean(),
});
export type TeacherInput = z.output<typeof teacherSchema>;
export type TeacherFormValues = z.input<typeof teacherSchema>;

export const teacherIdSchema = z.object({ teacherId: uuidSchema });

// ── Courses & curriculum ────────────────────────────────────────────────────────

export const courseSchema = z
  .object({
    courseId: optionalUuid,
    /** Only used on create — it is part of every batch code (BDG-SCR-1-202611-01). */
    code: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9][A-Z0-9-]{1,19}$/, "2–20 letters, digits or dashes")
      .optional(),
    name: z.string().trim().min(3, "Enter the course name").max(120),
    slug: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Lowercase letters, digits and dashes")
      .max(80)
      .optional()
      .or(z.literal("")),
    description: optionalText(2000),
    track: z.enum(COURSE_TRACKS),
    level: z.number({ error: "Required" }).int().min(1).max(10),
    minAge: z.number({ error: "Required" }).int().min(3).max(18),
    maxAge: z.number({ error: "Required" }).int().min(3).max(18),
    sessionDurationMinutes: z.number({ error: "Required" }).int().min(15).max(480),
    requiredKitTypeId: optionalUuid,
    isTrialAvailable: z.boolean(),
    isActive: z.boolean(),
  })
  .refine((v) => v.courseId || v.code, { path: ["code"], message: "Code is required" })
  .refine((v) => v.maxAge >= v.minAge, { path: ["maxAge"], message: "Below the minimum age" });
export type CourseInput = z.output<typeof courseSchema>;
export type CourseFormValues = z.input<typeof courseSchema>;

export const courseModuleSchema = z.object({
  courseId: uuidSchema,
  moduleId: optionalUuid,
  title: z.string().trim().min(2, "Enter a title").max(150),
  description: optionalText(1000),
});
export type CourseModuleInput = z.output<typeof courseModuleSchema>;

export const lessonSchema = z.object({
  moduleId: uuidSchema,
  lessonId: optionalUuid,
  title: z.string().trim().min(2, "Enter a title").max(150),
  objectives: optionalText(2000),
  contentUrl: z.union([z.literal(""), z.url("Enter a full link (https://…)")]).optional(),
  durationMinutes: z.number({ error: "Required" }).int().min(15).max(480),
});
export type LessonInput = z.output<typeof lessonSchema>;
export type LessonFormValues = z.input<typeof lessonSchema>;

export const curriculumItemSchema = z.object({
  kind: z.enum(["module", "lesson"]),
  id: uuidSchema,
});
export const curriculumMoveSchema = curriculumItemSchema.extend({ direction: z.enum(["up", "down"]) });

// ── Availability ────────────────────────────────────────────────────────────────

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "HH:MM");

export const availabilitySchema = z
  .object({
    teacherId: uuidSchema,
    branchId: uuidSchema,
    windows: z
      .array(z.object({ dayOfWeek: z.number().int().min(0).max(6), startTime: time, endTime: time }))
      .max(28),
  })
  .superRefine((v, ctx) => {
    v.windows.forEach((w, i) => {
      if (w.endTime <= w.startTime) ctx.addIssue({ code: "custom", path: ["windows", i, "endTime"], message: "Ends before it starts" });
      else if (hhmmToMinutes(w.endTime) - hhmmToMinutes(w.startTime) < 30) {
        ctx.addIssue({ code: "custom", path: ["windows", i, "endTime"], message: "At least 30 minutes" });
      }
    });
    for (let d = 0; d <= 6; d++) {
      const day = v.windows
        .map((w, i) => ({ ...w, i }))
        .filter((w) => w.dayOfWeek === d)
        .sort((a, b) => a.startTime.localeCompare(b.startTime));
      for (let k = 1; k < day.length; k++) {
        if (day[k]!.startTime < day[k - 1]!.endTime) {
          ctx.addIssue({ code: "custom", path: ["windows", day[k]!.i, "startTime"], message: "Overlaps another time that day" });
        }
      }
    }
  });
export type AvailabilityInput = z.output<typeof availabilitySchema>;

// ── Notification templates ──────────────────────────────────────────────────────

export const templateSchema = z
  .object({
    event: z.string().min(3).max(40),
    channel: z.enum(["WHATSAPP", "EMAIL"]),
    locale: z.string().regex(/^[a-z]{2}$/).default("id"),
    subject: optionalText(200),
    body: z.string().trim().min(10, "Too short").max(4000),
    providerTemplateName: z
      .union([z.literal(""), z.string().trim().regex(/^[a-z0-9_]{1,512}$/, "Lowercase letters, digits and _ only")])
      .optional(),
    isActive: z.boolean(),
  })
  .superRefine((v, ctx) => {
    if (v.channel === "WHATSAPP" && v.body.length > WHATSAPP_BODY_MAX) {
      ctx.addIssue({ code: "custom", path: ["body"], message: `WhatsApp templates are limited to ${WHATSAPP_BODY_MAX} characters` });
    }
    if (v.channel === "EMAIL" && !v.subject) ctx.addIssue({ code: "custom", path: ["subject"], message: "Email needs a subject" });
  });
export type TemplateInput = z.output<typeof templateSchema>;

export const templateKeySchema = z.object({
  event: z.string().min(3).max(40),
  channel: z.enum(["WHATSAPP", "EMAIL"]),
  locale: z.string().regex(/^[a-z]{2}$/).default("id"),
});
