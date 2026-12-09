import { z } from "zod";
import { LEAD_NOTE_TYPES, LEAD_STATUSES } from "@/lib/constants/crm";
import { optionalEmail, optionalUuid, pageSchema, phoneSchema, uuidSchema } from "./common";

const utm = z.string().trim().max(100).optional();

/** Public landing-page form. Shared by the client form (RHF) and the server action. */
export const publicLeadSchema = z.object({
  branchId: z.uuid("Pilih cabang terdekat"),
  parentName: z.string().trim().min(2, "Nama orang tua minimal 2 huruf").max(100),
  parentPhone: phoneSchema,
  parentEmail: optionalEmail,
  childName: z.string().trim().min(2, "Nama anak minimal 2 huruf").max(100),
  childAge: z
    .number({ error: "Isi usia anak" })
    .int("Usia harus bilangan bulat")
    .min(4, "Usia minimal 4 tahun")
    .max(17, "Usia maksimal 17 tahun"),
  preferredCourseId: optionalUuid,
  consent: z.boolean().refine((v) => v, "Mohon setujui kebijakan privasi untuk melanjutkan"),
  /** Honeypot — real users never fill it. */
  website: z.string().optional(),
  turnstileToken: z.string().optional(),
  utmSource: utm,
  utmMedium: utm,
  utmCampaign: utm,
});
export type PublicLeadInput = z.output<typeof publicLeadSchema>;
export type PublicLeadFormValues = z.input<typeof publicLeadSchema>;

export const leadStatusChangeSchema = z
  .object({
    leadId: uuidSchema,
    toStatus: z.enum(LEAD_STATUSES),
    reason: z.string().trim().max(500).optional(),
  })
  .refine((v) => v.toStatus !== "DROPPED" || (v.reason?.length ?? 0) >= 3, {
    path: ["reason"],
    message: "Give a short reason for dropping this lead",
  });
export type LeadStatusChangeInput = z.output<typeof leadStatusChangeSchema>;

export const leadNoteSchema = z.object({
  leadId: uuidSchema,
  type: z.enum(LEAD_NOTE_TYPES),
  content: z.string().trim().min(1, "Write something").max(2000),
});
export type LeadNoteInput = z.output<typeof leadNoteSchema>;

export const leadAssignSchema = z.object({
  leadId: uuidSchema,
  assignedToId: z.uuid().nullable(),
});

export const leadListQuerySchema = z.object({
  q: z.string().trim().max(100).optional().catch(undefined),
  status: z.enum(LEAD_STATUSES).optional().catch(undefined),
  page: pageSchema,
});
export type LeadListQuery = z.output<typeof leadListQuerySchema>;
