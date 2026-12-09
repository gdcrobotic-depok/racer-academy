import { z } from "zod";
import { ACCOUNT_SUBTYPES, ACCOUNT_TYPES, CASH_FLOW_CATEGORIES, MANUAL_JOURNAL_SOURCES } from "@/lib/constants/finance";
import { dateKeySchema, optionalUuid, uuidSchema } from "./common";

const rupiah = z.number({ error: "Enter an amount" }).int("Whole rupiah only").min(0).max(100_000_000_000);

export const journalLineSchema = z
  .object({
    accountId: uuidSchema,
    debit: rupiah,
    credit: rupiah,
    memo: z.string().trim().max(300).optional(),
  })
  .refine((l) => (l.debit > 0) !== (l.credit > 0), { path: ["debit"], message: "Enter a debit or a credit" });

export const manualJournalSchema = z
  .object({
    branchId: uuidSchema,
    entryDate: dateKeySchema,
    description: z.string().trim().min(3, "Describe the entry").max(300),
    sourceType: z.enum(MANUAL_JOURNAL_SOURCES),
    lines: z.array(journalLineSchema).min(2, "At least two lines").max(50),
  })
  .refine((v) => v.lines.reduce((s, l) => s + l.debit, 0) === v.lines.reduce((s, l) => s + l.credit, 0), {
    path: ["lines"],
    message: "Debits and credits must be equal",
  });
export type ManualJournalInput = z.output<typeof manualJournalSchema>;
export type ManualJournalFormValues = z.input<typeof manualJournalSchema>;

export const reverseJournalSchema = z.object({
  entryId: uuidSchema,
  reverseOn: dateKeySchema,
  reason: z.string().trim().min(3, "Give a reason").max(300),
});

export const gatewayPayoutSchema = z
  .object({
    branchId: uuidSchema,
    payoutDate: dateKeySchema,
    grossAmount: rupiah.min(1),
    feeAmount: rupiah,
    bankAccountId: uuidSchema,
    reference: z.string().trim().max(100).optional(),
  })
  .refine((v) => v.feeAmount < v.grossAmount, { path: ["feeAmount"], message: "Fee must be below the gross amount" });

export const expenseSchema = z
  .object({
    branchId: uuidSchema,
    expenseDate: dateKeySchema,
    categoryAccountId: uuidSchema,
    vendorName: z.string().trim().max(120).optional(),
    description: z.string().trim().min(3, "Describe the expense").max(300),
    amount: rupiah.min(1, "Amount must be above zero"),
    taxAmount: rupiah,
    payNow: z.boolean(),
    paymentAccountId: optionalUuid,
  })
  .refine((v) => !v.payNow || v.paymentAccountId, { path: ["paymentAccountId"], message: "Choose the cash/bank account" });
export type ExpenseInput = z.output<typeof expenseSchema>;
export type ExpenseFormValues = z.input<typeof expenseSchema>;

export const expenseActionSchema = z.object({
  expenseId: uuidSchema,
  action: z.enum(["approve", "pay", "void"]),
  paymentAccountId: optionalUuid,
  paidOn: dateKeySchema.optional(),
});

export const periodActionSchema = z.object({
  periodId: uuidSchema,
  action: z.enum(["close", "lock", "reopen", "unlock"]),
});

export const accountSchema = z.object({
  code: z.string().trim().regex(/^\d-\d{4}$/, "Format 6-1234"),
  name: z.string().trim().min(3).max(120),
  type: z.enum(ACCOUNT_TYPES),
  subtype: z.enum(ACCOUNT_SUBTYPES),
  normalBalance: z.enum(["DEBIT", "CREDIT"]),
  cashFlowCategory: z.union([z.literal(""), z.enum(CASH_FLOW_CATEGORIES)]).optional(),
  parentId: optionalUuid,
});
export type AccountFormValues = z.input<typeof accountSchema>;
export type AccountInput = z.output<typeof accountSchema>;

/** Report filters from searchParams — invalid values fall back to defaults. */
export function reportRangeSchema(defaults: { from: string; to: string }) {
  return z.object({
    from: dateKeySchema.catch(defaults.from),
    to: dateKeySchema.catch(defaults.to),
    branch: z.uuid().optional().catch(undefined),
  });
}
