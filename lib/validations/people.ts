import { z } from "zod";
import { ATTENDANCE_STATUSES, GUARDIAN_RELATIONSHIPS } from "@/lib/constants/operations";
import { isValidPhone } from "@/lib/utils/phone";
import { dateKeySchema, optionalEmail, optionalUuid, pageSchema, uuidSchema } from "./common";

const optionalText = (max: number) => z.string().trim().max(max).optional();
const optionalDate = z.union([z.literal(""), dateKeySchema]).optional();
const phone = z.string().trim().min(8, "Phone number too short").max(20).refine(isValidPhone, "Invalid phone number");

// ── Parents (guardians) ─────────────────────────────────────────────────────────

export const guardianSchema = z.object({
  guardianId: optionalUuid, // set = update
  branchId: uuidSchema,
  fullName: z.string().trim().min(2, "Enter the parent's name").max(100),
  phone,
  email: optionalEmail,
  address: optionalText(300),
  whatsappOptIn: z.boolean(),
  emailOptIn: z.boolean(),
});
export type GuardianInput = z.output<typeof guardianSchema>;
export type GuardianFormValues = z.input<typeof guardianSchema>;

export const guardianListQuerySchema = z.object({
  q: z.string().trim().max(100).optional().catch(undefined),
  page: pageSchema,
});

// ── Students ────────────────────────────────────────────────────────────────────

const studentFields = {
  fullName: z.string().trim().min(2, "At least 2 characters").max(100),
  nickname: optionalText(40),
  dateOfBirth: optionalDate,
  schoolName: optionalText(120),
  gradeLevel: optionalText(30),
  medicalNotes: optionalText(1000),
  notes: optionalText(1000),
  photoConsent: z.boolean(),
};

/**
 * New student, linked to an existing parent of the branch or a new one. Flat shape so it
 * maps onto one React Hook Form; mode-dependent rules live in superRefine.
 */
export const createStudentSchema = z
  .object({
    branchId: uuidSchema,
    ...studentFields,
    guardianMode: z.enum(["existing", "new"]),
    existingGuardianId: optionalUuid,
    guardianName: optionalText(100),
    guardianPhone: optionalText(20),
    guardianEmail: optionalEmail,
    relationship: z.enum(GUARDIAN_RELATIONSHIPS),
  })
  .superRefine((v, ctx) => {
    if (v.guardianMode === "existing") {
      if (!v.existingGuardianId) ctx.addIssue({ code: "custom", path: ["existingGuardianId"], message: "Choose the parent" });
      return;
    }
    if (!v.guardianName || v.guardianName.length < 2) ctx.addIssue({ code: "custom", path: ["guardianName"], message: "Enter the parent's name" });
    if (!v.guardianPhone || !isValidPhone(v.guardianPhone)) ctx.addIssue({ code: "custom", path: ["guardianPhone"], message: "Enter a valid WhatsApp number" });
  });
export type CreateStudentInput = z.output<typeof createStudentSchema>;
export type CreateStudentFormValues = z.input<typeof createStudentSchema>;

export const updateStudentSchema = z.object({
  studentId: uuidSchema,
  ...studentFields,
  status: z.enum(["ACTIVE", "INACTIVE", "GRADUATED"]),
});
export type UpdateStudentInput = z.output<typeof updateStudentSchema>;
export type UpdateStudentFormValues = z.input<typeof updateStudentSchema>;

// ── Student ↔ parent links ──────────────────────────────────────────────────────

export const guardianLinkSchema = z.object({
  studentId: uuidSchema,
  guardianId: uuidSchema,
  relationship: z.enum(GUARDIAN_RELATIONSHIPS),
  isPrimary: z.boolean(),
  isBillingContact: z.boolean(),
});
export type GuardianLinkInput = z.output<typeof guardianLinkSchema>;

export const guardianUnlinkSchema = z.object({ studentId: uuidSchema, guardianId: uuidSchema });

export const guardianSearchSchema = z.object({
  branchId: uuidSchema,
  q: z.string().trim().min(2, "Type at least 2 characters").max(100),
});

// ── Attendance register ─────────────────────────────────────────────────────────

export const attendanceRegisterSchema = z.object({
  sessionId: uuidSchema,
  entries: z
    .array(z.object({ studentId: uuidSchema, status: z.enum(ATTENDANCE_STATUSES), note: optionalText(300) }))
    .min(1, "Mark at least one student")
    .max(100),
  /** Close the session afterwards (unmarked → absent, lesson progress, badges). */
  complete: z.boolean(),
});
export type AttendanceRegisterInput = z.output<typeof attendanceRegisterSchema>;

export const attendanceDayQuerySchema = z.object({
  date: dateKeySchema.optional().catch(undefined),
  branch: z.uuid().optional().catch(undefined),
});

export const attendanceSummaryQuerySchema = z.object({
  from: dateKeySchema.optional().catch(undefined),
  to: dateKeySchema.optional().catch(undefined),
  branch: z.uuid().optional().catch(undefined),
  batch: z.uuid().optional().catch(undefined),
});
