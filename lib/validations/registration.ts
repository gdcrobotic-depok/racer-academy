import { z } from "zod";
import { REGISTRATION_STATUSES } from "@/lib/constants/registration";
import { optionalEmail, pageSchema, phoneSchema, uuidSchema } from "./common";

const utm = z.string().trim().max(100).optional();

/** Public /daftar form. Shared by the client form (RHF) and the server action. */
export const publicRegistrationSchema = z.object({
  branchId: z.uuid("Pilih cabang"),
  parentName: z.string().trim().min(2, "Nama orang tua minimal 2 huruf").max(100),
  parentPhone: phoneSchema,
  parentEmail: optionalEmail,
  childName: z.string().trim().min(2, "Nama anak minimal 2 huruf").max(100),
  childAge: z
    .number({ error: "Isi usia anak" })
    .int("Usia harus bilangan bulat")
    .min(3, "Usia minimal 3 tahun")
    .max(18, "Usia maksimal 18 tahun"),
  batchId: z.uuid("Pilih kelas"),
  planId: z.uuid("Pilih paket pembayaran"),
  consent: z.boolean().refine((v) => v, "Mohon setujui kebijakan privasi untuk melanjutkan"),
  /** Honeypot — real users never fill it. */
  website: z.string().optional(),
  turnstileToken: z.string().optional(),
  utmSource: utm,
  utmMedium: utm,
  utmCampaign: utm,
});
export type PublicRegistrationInput = z.output<typeof publicRegistrationSchema>;
export type PublicRegistrationFormValues = z.input<typeof publicRegistrationSchema>;

export const registrationTokenSchema = z.string().regex(/^[a-f0-9]{64}$/, "Tautan tidak valid");

/** Multipart fields of the transfer-proof upload (the file is checked separately). */
export const transferProofFieldsSchema = z.object({
  payerName: z.string().trim().min(2, "Isi nama pemilik rekening").max(100),
  bankName: z.string().trim().min(2, "Isi nama bank pengirim").max(50),
  transferredOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Isi tanggal transfer"),
});

export const reviewProofSchema = z.discriminatedUnion("decision", [
  z.object({ proofId: uuidSchema, decision: z.literal("approve") }),
  z.object({
    proofId: uuidSchema,
    decision: z.literal("reject"),
    reason: z.string().trim().min(3, "Tuliskan alasan penolakan").max(300),
  }),
]);

export const cancelRegistrationSchema = z.object({
  registrationId: uuidSchema,
  reason: z.string().trim().min(3, "Tuliskan alasan pembatalan").max(300),
});

export const registrationSettingsSchema = z.object({
  bankName: z.string().trim().max(50),
  accountNumber: z.string().trim().max(40),
  accountName: z.string().trim().max(100),
});

export const registrationListQuerySchema = z.object({
  q: z.string().trim().max(100).optional().catch(undefined),
  status: z.enum(REGISTRATION_STATUSES).optional().catch(undefined),
  page: pageSchema,
});
