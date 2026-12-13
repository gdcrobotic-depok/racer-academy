import { z } from "zod";
import { BILLING_CYCLES, GATEWAY_METHODS, INVOICE_ITEM_TYPES, INVOICE_STATUSES, MANUAL_METHODS } from "@/lib/constants/billing";
import { dateKeySchema, optionalUuid, pageSchema, uuidSchema } from "./common";

const rupiah = z.number({ error: "Enter an amount" }).int("Whole rupiah only").min(0).max(10_000_000_000);
const optionalRupiah = rupiah.optional();

export const planSchema = z
  .object({
    code: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9-]{3,30}$/, "3–30 letters, digits or dashes"),
    name: z.string().trim().min(3).max(100),
    courseId: optionalUuid,
    branchId: optionalUuid,
    cycle: z.enum(BILLING_CYCLES),
    price: rupiah.min(1, "Price must be above zero"),
    sessionsIncluded: z.number().int().min(1).max(200).optional(),
    termMonths: z.number().int().min(1).max(24).optional(),
    registrationFee: rupiah,
    taxRatePercent: z.number().min(0).max(100),
  })
  .refine((v) => v.cycle !== "TERM" || v.termMonths, { path: ["termMonths"], message: "Required for term packages" })
  .refine((v) => v.cycle !== "PACKAGE" || v.sessionsIncluded, { path: ["sessionsIncluded"], message: "Required for session packages" });
export type PlanInput = z.output<typeof planSchema>;
export type PlanFormValues = z.input<typeof planSchema>;

export const togglePlanSchema = z.object({ planId: uuidSchema, isActive: z.boolean() });

export const subscriptionSchema = z.object({
  enrollmentId: uuidSchema,
  planId: uuidSchema,
  guardianId: uuidSchema,
  startDate: dateKeySchema,
  priceOverride: optionalRupiah,
  discountPercent: z.number().min(0).max(100),
  paymentTermDays: z.number().int().min(1).max(60),
  billNow: z.boolean(),
});
export type SubscriptionInput = z.output<typeof subscriptionSchema>;

export const subscriptionStatusSchema = z.object({
  subscriptionId: uuidSchema,
  action: z.enum(["pause", "resume", "cancel"]),
});

export const invoiceLineSchema = z
  .object({
    type: z.enum(INVOICE_ITEM_TYPES),
    description: z.string().trim().min(2, "Describe the line").max(200),
    quantity: z.number({ error: "Qty" }).int().min(1).max(100),
    unitPrice: rupiah,
    discount: rupiah,
  })
  .refine((l) => l.discount <= l.quantity * l.unitPrice, { path: ["discount"], message: "More than the line total" });

export const manualInvoiceSchema = z
  .object({
    branchId: uuidSchema,
    guardianId: uuidSchema,
    studentId: optionalUuid,
    issueDate: dateKeySchema,
    dueDate: dateKeySchema,
    lines: z.array(invoiceLineSchema).min(1, "Add at least one line").max(30),
    taxRatePercent: z.number().min(0).max(100),
    notes: z.string().trim().max(1000).optional(),
    issueNow: z.boolean(),
  })
  .refine((v) => v.dueDate >= v.issueDate, { path: ["dueDate"], message: "Due before the issue date" });
export type ManualInvoiceInput = z.output<typeof manualInvoiceSchema>;
export type ManualInvoiceFormValues = z.input<typeof manualInvoiceSchema>;

export const invoiceIdSchema = z.object({ invoiceId: uuidSchema });

export const voidInvoiceSchema = z.object({
  invoiceId: uuidSchema,
  reason: z.string().trim().min(3, "Give a short reason").max(500),
});

export const manualPaymentSchema = z.object({
  invoiceId: uuidSchema,
  amount: rupiah.min(1, "Amount must be above zero"),
  method: z.enum(MANUAL_METHODS),
  paidOn: dateKeySchema,
  reference: z.string().trim().max(100).optional(),
});

export const publicTokenSchema = z.string().regex(/^[a-f0-9]{64}$/, "Invalid link");

export const publicCheckoutSchema = z.object({
  token: publicTokenSchema,
  method: z.enum(GATEWAY_METHODS),
  /** Where the gateway sends the parent back; only our own registration page is allowed. */
  returnPath: z
    .string()
    .regex(/^\/daftar\/[a-f0-9]{64}$/)
    .optional(),
});

const optionalDateKey = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().catch(undefined);

/** Date-range filters on billing lists: both ends optional and inclusive; swapped if reversed. */
function orderedRange<T extends { from?: string; to?: string }>(v: T): T {
  return v.from && v.to && v.from > v.to ? { ...v, from: v.to, to: v.from } : v;
}

export const invoiceListQuerySchema = z
  .object({
    q: z.string().trim().max(100).optional().catch(undefined),
    status: z.enum(INVOICE_STATUSES).optional().catch(undefined),
    from: optionalDateKey,
    to: optionalDateKey,
    dateBy: z.enum(["issue", "due"]).catch("issue"),
    page: pageSchema,
  })
  .transform(orderedRange);

export const paymentListQuerySchema = z
  .object({
    status: z.enum(["ALL", "SUCCEEDED", "PENDING", "FAILED"]).catch("ALL"),
    from: optionalDateKey,
    to: optionalDateKey,
  })
  .transform(orderedRange);

export const subscriptionListQuerySchema = z
  .object({
    status: z.enum(["ACTIVE", "PAUSED", "CANCELLED", "ENDED"]).catch("ACTIVE"),
    from: optionalDateKey,
    to: optionalDateKey,
    dateBy: z.enum(["start", "next"]).catch("start"),
  })
  .transform(orderedRange);
