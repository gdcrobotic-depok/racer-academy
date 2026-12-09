import { z } from "zod";

export const KB_SOURCES = ["MANUAL", "DATABASE", "WEBSITE", "WHATSAPP"] as const;
export const KB_STATUSES = ["ACTIVE", "DRAFT", "ARCHIVED"] as const;

const optionalBranch = z
  .string()
  .optional()
  .transform((v) => v || null)
  .pipe(z.uuid().nullable());

export const kbEntrySchema = z
  .object({
    id: z.uuid().optional(),
    branchId: optionalBranch,
    title: z.string().trim().min(1, "Title is required").max(300, "At most 300 characters"),
    content: z.string().trim().max(12000, "At most 12000 characters"),
    status: z.enum(KB_STATUSES),
  })
  .refine((v) => v.status !== "ACTIVE" || v.content.length > 0, {
    path: ["content"],
    message: "Write the answer before making it active",
  });

export const kbStatusSchema = z.object({ id: z.uuid(), status: z.enum(KB_STATUSES) });
export const kbIdSchema = z.object({ id: z.uuid() });
export const kbSyncSchema = z.object({ source: z.enum(["DATABASE", "WEBSITE", "WHATSAPP"]) });
export const kbSettingsSchema = z.object({ kbAutoSync: z.boolean(), kbAutoMineWhatsapp: z.boolean() });
export const kbAskSchema = z.object({
  question: z.string().trim().min(3, "Type a question").max(500),
  branchId: optionalBranch,
});

export const kbQuerySchema = z.object({
  q: z.string().trim().max(100).optional().catch(undefined),
  source: z.enum(KB_SOURCES).optional().catch(undefined),
  status: z.enum(KB_STATUSES).optional().catch(undefined),
});
