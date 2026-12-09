import { z } from "zod";
import { DEAL_STAGES, DEMO_OUTCOMES, LOGGABLE_ACTIVITY_TYPES, PRICING_MODELS, SCHOOL_LEVELS } from "@/lib/constants/schools";
import { dateKeySchema, optionalEmail, optionalUuid, uuidSchema } from "./common";

const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => (v ? v : undefined));
const rupiah = z.number({ error: "Enter an amount" }).int("Whole rupiah only").min(0).max(100_000_000_000);
const optionalInt = (max: number) =>
  z
    .union([z.number().int().min(0).max(max), z.nan(), z.undefined(), z.null()])
    .transform((v) => (typeof v === "number" && !Number.isNaN(v) ? v : undefined));
const timeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM");

// ── Schools & contacts ──────────────────────────────────────────────────────────

export const schoolSchema = z.object({
  schoolId: optionalUuid, // set = update
  branchId: uuidSchema,
  name: z.string().trim().min(3, "Enter the school name").max(150),
  level: z.enum(SCHOOL_LEVELS),
  address: text(300),
  city: text(80),
  phone: text(20),
  email: optionalEmail.transform((v) => (v ? v : undefined)),
  npwp: text(30),
  studentPopulation: optionalInt(100_000),
  ownerId: optionalUuid,
  notes: text(1000),
  isActive: z.boolean().default(true),
});
export type SchoolFormValues = z.input<typeof schoolSchema>;
export type SchoolInput = z.output<typeof schoolSchema>;

export const schoolContactSchema = z.object({
  contactId: optionalUuid,
  schoolId: uuidSchema,
  fullName: z.string().trim().min(2, "Enter the name").max(120),
  position: text(80),
  phone: text(20),
  email: optionalEmail.transform((v) => (v ? v : undefined)),
  isPrimary: z.boolean(),
  isBilling: z.boolean(),
});
export type SchoolContactInput = z.output<typeof schoolContactSchema>;

// ── Deals & activities ──────────────────────────────────────────────────────────

export const dealSchema = z.object({
  dealId: optionalUuid,
  schoolId: uuidSchema,
  title: z.string().trim().min(3, "Name the opportunity").max(150),
  courseId: optionalUuid,
  expectedStudents: optionalInt(5000),
  expectedValue: rupiah,
  expectedStartDate: z.union([z.literal(""), dateKeySchema]).optional().transform((v) => (v ? v : undefined)),
  ownerId: optionalUuid,
  nextStep: text(300),
  nextFollowUpOn: z.union([z.literal(""), dateKeySchema]).optional().transform((v) => (v ? v : undefined)),
});
export type DealFormValues = z.input<typeof dealSchema>;
export type DealInput = z.output<typeof dealSchema>;

export const dealStageSchema = z
  .object({
    dealId: uuidSchema,
    stage: z.enum(DEAL_STAGES),
    lostReason: text(300),
    note: text(500),
  })
  .refine((v) => v.stage !== "LOST" || !!v.lostReason, { path: ["lostReason"], message: "Why was it lost?" });

export const schoolActivitySchema = z.object({
  schoolId: uuidSchema,
  dealId: optionalUuid,
  type: z.enum(LOGGABLE_ACTIVITY_TYPES),
  summary: z.string().trim().min(2, "Write what happened").max(2000),
  followUpOn: z.union([z.literal(""), dateKeySchema]).optional().transform((v) => (v ? v : undefined)),
});

// ── Demos ───────────────────────────────────────────────────────────────────────

export const demoSchema = z.object({
  demoId: optionalUuid,
  schoolId: uuidSchema,
  dealId: optionalUuid,
  date: dateKeySchema,
  time: timeSchema,
  durationMinutes: z.number().int().min(15).max(480),
  teacherId: optionalUuid,
  location: text(150),
  audience: text(150),
  expectedParticipants: optionalInt(5000),
  kitsNote: text(300),
});
export type DemoFormValues = z.input<typeof demoSchema>;
export type DemoInput = z.output<typeof demoSchema>;

export const demoResultSchema = z
  .object({
    demoId: uuidSchema,
    status: z.enum(["DONE", "CANCELLED", "NO_SHOW"]),
    outcome: z.enum(DEMO_OUTCOMES).optional(),
    actualParticipants: optionalInt(5000),
    feedback: text(2000),
  })
  .refine((v) => v.status !== "DONE" || !!v.outcome, { path: ["outcome"], message: "How did it go?" });

// ── Contracts ───────────────────────────────────────────────────────────────────

export const weeklySlotSchema = z
  .object({ dayOfWeek: z.number().int().min(0).max(6), startTime: timeSchema, endTime: timeSchema })
  .refine((r) => r.endTime > r.startTime, { path: ["endTime"], message: "Must end after it starts" });
export type WeeklySlot = z.output<typeof weeklySlotSchema>;

export const contractSchema = z
  .object({
    contractId: optionalUuid, // set = update a draft
    schoolId: uuidSchema,
    dealId: optionalUuid,
    courseId: uuidSchema,
    teacherId: uuidSchema,
    title: z.string().trim().min(3, "Name the programme").max(150),
    academicYear: z.string().trim().regex(/^\d{4}\/\d{4}$/, "e.g. 2026/2027"),
    termLabel: text(60),
    startDate: dateKeySchema,
    endDate: dateKeySchema,
    pricingModel: z.enum(PRICING_MODELS),
    pricePerStudent: rupiah,
    minBilledStudents: z.number().int().min(0).max(500),
    flatFee: rupiah,
    installments: z.number().int().min(1).max(12),
    taxPercent: z.number().min(0).max(100),
    paymentTermDays: z.number().int().min(0).max(120),
    maxStudents: z.number().int().min(1).max(500),
    weeklySchedule: z.array(weeklySlotSchema).min(1, "Add at least one weekly class time").max(7),
    location: text(150),
    notes: text(2000),
  })
  .refine((v) => v.endDate >= v.startDate, { path: ["endDate"], message: "Ends before it starts" })
  .refine((v) => v.pricingModel !== "PER_STUDENT_MONTHLY" || v.pricePerStudent > 0, { path: ["pricePerStudent"], message: "Enter the monthly price per student" })
  .refine((v) => v.pricingModel !== "FLAT_PER_TERM" || v.flatFee > 0, { path: ["flatFee"], message: "Enter the term fee" });
export type ContractFormValues = z.input<typeof contractSchema>;
export type ContractInput = z.output<typeof contractSchema>;

export const contractActionSchema = z.object({
  contractId: uuidSchema,
  action: z.enum(["send", "activate", "complete", "terminate", "cancel", "delete"]),
  signedAt: z.union([z.literal(""), dateKeySchema]).optional().transform((v) => (v ? v : undefined)),
  signedByName: text(120),
  reason: text(300),
});

export const rosterImportSchema = z.object({
  contractId: uuidSchema,
  /** One pupil per line: "Name; class; DOB(optional)". */
  students: z
    .array(z.object({ fullName: z.string().trim().min(2).max(120), gradeLevel: text(30), dateOfBirth: z.union([z.literal(""), dateKeySchema]).optional() }))
    .min(1, "Add at least one pupil")
    .max(500),
  startDate: dateKeySchema,
});

export const rosterWithdrawSchema = z.object({ enrollmentId: uuidSchema, reason: z.string().trim().min(3).max(200), endDate: dateKeySchema });

// ── Billing ─────────────────────────────────────────────────────────────────────

export const schoolInvoiceSchema = z
  .object({
    schoolId: uuidSchema,
    contractId: optionalUuid,
    issueDate: dateKeySchema,
    dueDate: dateKeySchema,
    description: z.string().trim().min(3).max(200),
    lines: z
      .array(z.object({ description: z.string().trim().min(2).max(200), quantity: z.number().int().min(1).max(100_000), unitPrice: rupiah }))
      .min(1)
      .max(30),
    taxPercent: z.number().min(0).max(100),
    notes: text(500),
  })
  .refine((v) => v.dueDate >= v.issueDate, { path: ["dueDate"], message: "Due before it is issued" });
export type SchoolInvoiceInput = z.output<typeof schoolInvoiceSchema>;

export const schoolPaymentSchema = z
  .object({
    invoiceId: uuidSchema,
    paymentDate: dateKeySchema,
    amount: rupiah,
    withholdingAmount: rupiah,
    depositAccountId: uuidSchema,
    reference: text(100),
    notes: text(500),
  })
  .refine((v) => v.amount + v.withholdingAmount > 0, { path: ["amount"], message: "Enter the amount received" });
export type SchoolPaymentInput = z.output<typeof schoolPaymentSchema>;

export const voidSchoolDocSchema = z.object({ id: uuidSchema, reason: z.string().trim().min(3, "Give a reason").max(300) });
