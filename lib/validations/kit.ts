import { z } from "zod";
import { KIT_RETURN_CONDITIONS } from "@/lib/constants/operations";
import { dateKeySchema, uuidSchema } from "./common";

export const createKitSchema = z.object({
  branchId: uuidSchema,
  kitTypeId: uuidSchema,
  serialNumber: z
    .string()
    .trim()
    .min(3, "At least 3 characters")
    .max(60)
    .regex(/^[A-Za-z0-9._\-/]+$/, "Letters, digits and . _ - / only"),
  assetTag: z.string().trim().max(40).optional(),
  purchaseDate: z.union([z.literal(""), dateKeySchema]).optional(),
  purchaseCost: z.number().min(0).max(1_000_000_000).optional(),
});
export type CreateKitInput = z.output<typeof createKitSchema>;
export type CreateKitFormValues = z.input<typeof createKitSchema>;

export const createKitTypeSchema = z.object({
  code: z
    .string()
    .trim()
    .min(2, "At least 2 characters")
    .max(30, "At most 30 characters")
    .regex(/^[A-Za-z0-9_-]+$/, "Letters, digits, - and _ only"),
  name: z.string().trim().min(2, "At least 2 characters").max(120),
  manufacturer: z.string().trim().max(120).optional(),
  unitCost: z.number().min(0).max(1_000_000_000).optional(),
  salePrice: z.number().min(0).max(1_000_000_000).optional(),
});
export type CreateKitTypeInput = z.output<typeof createKitTypeSchema>;
export type CreateKitTypeFormValues = z.input<typeof createKitTypeSchema>;

/** Statuses staff may set by hand; ASSIGNED only comes from assigning the kit to a student. */
export const KIT_EDITABLE_STATUSES = ["AVAILABLE", "MAINTENANCE", "RETIRED", "LOST"] as const;
export const KIT_CONDITIONS = ["NEW", "GOOD", "FAIR", "DAMAGED"] as const;

export const updateKitSchema = createKitSchema.extend({
  kitId: uuidSchema,
  /** Omitted while the kit is assigned: the status is then kept as is. */
  status: z.enum(KIT_EDITABLE_STATUSES).optional(),
  condition: z.enum(KIT_CONDITIONS),
  notes: z.string().trim().max(1000).optional(),
});
export type UpdateKitInput = z.output<typeof updateKitSchema>;
export type UpdateKitFormValues = z.input<typeof updateKitSchema>;

export const removeKitSchema = z.object({ kitId: uuidSchema });

export const assignKitSchema = z.object({ kitId: uuidSchema, enrollmentId: uuidSchema });

export const returnKitSchema = z.object({
  assignmentId: uuidSchema,
  condition: z.enum(KIT_RETURN_CONDITIONS),
  missingParts: z.string().trim().max(300).optional(),
});
