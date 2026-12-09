import { z } from "zod";
import { GUARDIAN_RELATIONSHIPS } from "@/lib/constants/operations";
import { isValidPhone } from "@/lib/utils/phone";
import { dateKeySchema, optionalEmail, optionalUuid, uuidSchema } from "./common";

const optionalText = (max: number) => z.string().trim().max(max).optional();
const optionalDate = z.union([z.literal(""), dateKeySchema]).optional();

/**
 * Lead → Student wizard. Flat shape (not a discriminated union) so it maps 1:1 onto a
 * single React Hook Form; mode-dependent rules live in superRefine.
 */
export const convertLeadSchema = z
  .object({
    leadId: uuidSchema,

    guardianMode: z.enum(["new", "existing"]),
    existingGuardianId: optionalUuid,
    guardianName: optionalText(100),
    guardianPhone: optionalText(20),
    guardianEmail: optionalEmail,
    relationship: z.enum(GUARDIAN_RELATIONSHIPS),

    studentName: z.string().trim().min(2, "At least 2 characters").max(100),
    nickname: optionalText(50),
    dateOfBirth: optionalDate,
    schoolName: optionalText(120),
    gradeLevel: optionalText(30),
    medicalNotes: optionalText(1000),
    photoConsent: z.boolean(),

    batchId: optionalUuid,
    startDate: optionalDate,

    /** Optional: set up recurring billing for the enrolment right away. */
    planId: optionalUuid,
    discountPercent: z.number().min(0).max(100).optional(),
  })
  .superRefine((v, ctx) => {
    if (v.guardianMode === "existing" && !v.existingGuardianId) {
      ctx.addIssue({ code: "custom", path: ["existingGuardianId"], message: "Pick the existing guardian" });
    }
    if (v.guardianMode === "new") {
      if (!v.guardianName || v.guardianName.length < 2) {
        ctx.addIssue({ code: "custom", path: ["guardianName"], message: "Guardian name is required" });
      }
      if (!v.guardianPhone || !isValidPhone(v.guardianPhone)) {
        ctx.addIssue({ code: "custom", path: ["guardianPhone"], message: "Valid WhatsApp number required" });
      }
    }
    if (v.batchId && !v.startDate) {
      ctx.addIssue({ code: "custom", path: ["startDate"], message: "Choose the first class date" });
    }
    if (v.planId && !v.batchId) {
      ctx.addIssue({ code: "custom", path: ["planId"], message: "Choose a class to bill for" });
    }
  });

export type ConvertLeadInput = z.output<typeof convertLeadSchema>;
export type ConvertLeadFormValues = z.input<typeof convertLeadSchema>;
