import { z } from "zod";
import { isValidPhone } from "@/lib/utils/phone";

export const uuidSchema = z.uuid("Invalid id");

export const optionalUuid = z
  .union([z.literal(""), z.uuid()])
  .optional()
  .transform((v) => (v ? v : undefined));

export const phoneSchema = z
  .string()
  .trim()
  .min(8, "Nomor WhatsApp terlalu pendek")
  .max(20, "Nomor WhatsApp terlalu panjang")
  .refine(isValidPhone, "Nomor WhatsApp tidak valid");

export const optionalEmail = z.union([z.literal(""), z.email("Email tidak valid")]).optional();

export const dateKeySchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");

export const pageSchema = z.coerce.number().int().min(1).max(10_000).catch(1);
