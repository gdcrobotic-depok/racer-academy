import { z } from "zod";
import { toE164 } from "@/lib/utils/phone";
import { phoneSchema } from "./common";

/** A chat: phone in any common format → E.164, or a WhatsApp LID kept as "lid:<digits>". */
export const inboxPhoneSchema = z.union([
  z
    .string()
    .trim()
    .regex(/^lid:\d{8,20}$/),
  phoneSchema.transform(toE164),
]);

export const inboxReplySchema = z.object({
  phone: inboxPhoneSchema,
  body: z.string().trim().min(1, "Message cannot be empty").max(4000, "Message is too long (max 4000 characters)"),
});

export const inboxMarkReadSchema = z.object({ phone: inboxPhoneSchema });

export const inboxLinkSchema = z.object({
  chatId: z.string().regex(/^lid:\d{8,20}$/),
  phone: phoneSchema.transform(toE164),
});

export const inboxUnlinkSchema = z.object({ phone: phoneSchema.transform(toE164) });

export const agentApproveSchema = z.object({
  runId: z.uuid(),
  body: z.string().trim().min(1, "Message cannot be empty").max(4000, "Message is too long (max 4000 characters)"),
});

export const agentRejectSchema = z.object({ runId: z.uuid() });

export const agentSettingsSchema = z.object({
  enabled: z.boolean(),
  autopilot: z.boolean(),
  extraInstructions: z
    .string()
    .trim()
    .max(4000, "At most 4000 characters")
    .transform((v) => v || null),
});

export const knowledgeSchema = z.object({
  id: z.uuid().optional(),
  branchId: z
    .string()
    .optional()
    .transform((v) => v || null)
    .pipe(z.uuid().nullable()),
  title: z.string().trim().min(1, "Title is required").max(200),
  content: z.string().trim().min(1, "Content is required").max(8000, "At most 8000 characters"),
  isActive: z.boolean().default(true),
});

export const knowledgeDeleteSchema = z.object({ id: z.uuid() });

export const inboxQuerySchema = z.object({
  q: z.string().trim().max(100).optional().catch(undefined),
  phone: z
    .string()
    .optional()
    .transform((v) => {
      const parsed = v ? inboxPhoneSchema.safeParse(v) : null;
      return parsed?.success ? parsed.data : undefined;
    }),
});
