import { z } from "zod";
import { AR_ADJUSTMENT_KINDS, CASH_ACCOUNT_KINDS } from "@/lib/constants/finance";
import { dateKeySchema, optionalEmail, optionalUuid, uuidSchema } from "./common";

const rupiah = z.number({ error: "Enter an amount" }).int("Whole rupiah only").min(0).max(100_000_000_000);
const positive = rupiah.min(1, "Amount must be above zero");
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => (v ? v : undefined));

// ── Vendors ─────────────────────────────────────────────────────────────────────

export const vendorSchema = z.object({
  vendorId: optionalUuid, // set = update
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9][A-Z0-9-]{1,19}$/, "2–20 letters, digits or dashes"),
  name: z.string().trim().min(2, "Enter the vendor name").max(120),
  taxId: optionalText(30),
  email: optionalEmail.transform((v) => (v ? v : undefined)),
  phone: optionalText(20),
  address: optionalText(300),
  bankName: optionalText(60),
  bankAccountNo: optionalText(40),
  bankAccountName: optionalText(120),
  paymentTermDays: z.number().int().min(0).max(365),
  defaultAccountId: optionalUuid,
  isActive: z.boolean(),
});
export type VendorFormValues = z.input<typeof vendorSchema>;
export type VendorInput = z.output<typeof vendorSchema>;

// ── Bills ───────────────────────────────────────────────────────────────────────

export const billLineSchema = z.object({
  accountId: uuidSchema,
  description: z.string().trim().min(2, "Describe the line").max(300),
  amount: positive,
});

export const billSchema = z
  .object({
    branchId: uuidSchema,
    vendorId: uuidSchema,
    vendorInvoiceNo: optionalText(60),
    billDate: dateKeySchema,
    dueDate: dateKeySchema,
    lines: z.array(billLineSchema).min(1, "Add at least one line").max(50),
    taxAmount: rupiah,
    notes: optionalText(500),
    /** true = approve and post to A/P now; false = keep as draft. */
    approve: z.boolean(),
  })
  .refine((v) => v.dueDate >= v.billDate, { path: ["dueDate"], message: "Due date is before the bill date" });
export type BillFormValues = z.input<typeof billSchema>;
export type BillInput = z.output<typeof billSchema>;

export const billActionSchema = z.object({
  billId: uuidSchema,
  action: z.enum(["approve", "void", "delete"]),
  reason: optionalText(300),
});

export const billPaymentSchema = z
  .object({
    branchId: uuidSchema,
    vendorId: uuidSchema,
    paymentDate: dateKeySchema,
    paymentAccountId: uuidSchema,
    amount: positive,
    reference: optionalText(100),
    notes: optionalText(500),
    allocations: z.array(z.object({ billId: uuidSchema, amount: positive })).min(1, "Allocate the payment to at least one bill").max(100),
  })
  .refine((v) => v.allocations.reduce((s, a) => s + a.amount, 0) === v.amount, {
    path: ["allocations"],
    message: "Allocations must add up to the payment amount",
  });
export type BillPaymentInput = z.output<typeof billPaymentSchema>;

export const voidDocumentSchema = z.object({
  id: uuidSchema,
  reason: z.string().trim().min(3, "Give a reason").max(300),
  voidOn: dateKeySchema,
});

// ── A/R adjustments ─────────────────────────────────────────────────────────────

export const arAdjustmentSchema = z
  .object({
    kind: z.enum(AR_ADJUSTMENT_KINDS),
    invoiceId: optionalUuid, // all kinds except CREDIT_REFUND
    guardianId: optionalUuid, // CREDIT_REFUND
    cashAccountId: optionalUuid, // CREDIT_REFUND
    adjustmentDate: dateKeySchema,
    amount: positive,
    reason: z.string().trim().min(3, "Give a reason").max(300),
  })
  .superRefine((v, ctx) => {
    if (v.kind === "CREDIT_REFUND") {
      if (!v.guardianId) ctx.addIssue({ code: "custom", path: ["guardianId"], message: "Choose the parent" });
      if (!v.cashAccountId) ctx.addIssue({ code: "custom", path: ["cashAccountId"], message: "Choose the account paid from" });
    } else if (!v.invoiceId) {
      ctx.addIssue({ code: "custom", path: ["invoiceId"], message: "Choose the invoice" });
    }
  });
export type ArAdjustmentFormValues = z.input<typeof arAdjustmentSchema>;
export type ArAdjustmentInput = z.output<typeof arAdjustmentSchema>;

// ── Cash management ─────────────────────────────────────────────────────────────

export const cashAccountSchema = z.object({
  name: z.string().trim().min(3, "Name the account").max(120),
  kind: z.enum(CASH_ACCOUNT_KINDS).refine((k) => k !== "GATEWAY", "Gateway clearing is set up by the system"),
  branchId: optionalUuid,
  bankName: optionalText(60),
  accountNumber: optionalText(40),
  accountHolder: optionalText(120),
});
export type CashAccountFormValues = z.input<typeof cashAccountSchema>;
export type CashAccountInput = z.output<typeof cashAccountSchema>;

export const cashTransferSchema = z
  .object({
    branchId: uuidSchema,
    transferDate: dateKeySchema,
    fromAccountId: uuidSchema,
    toAccountId: uuidSchema,
    amount: positive,
    feeAmount: rupiah,
    reference: optionalText(100),
    notes: optionalText(500),
  })
  .refine((v) => v.fromAccountId !== v.toAccountId, { path: ["toAccountId"], message: "Choose a different account" });
export type CashTransferFormValues = z.input<typeof cashTransferSchema>;
export type CashTransferInput = z.output<typeof cashTransferSchema>;

const signedRupiah = z.number().int("Whole rupiah only").min(-100_000_000_000).max(100_000_000_000);

export const bankStatementImportSchema = z
  .object({
    cashAccountId: uuidSchema,
    branchId: uuidSchema,
    periodStart: dateKeySchema,
    periodEnd: dateKeySchema,
    openingBalance: signedRupiah,
    closingBalance: signedRupiah,
    lines: z
      .array(
        z.object({
          date: dateKeySchema,
          description: z.string().trim().min(1).max(300),
          reference: optionalText(100),
          amount: signedRupiah.refine((v) => v !== 0, "Zero amount"),
        }),
      )
      .min(1, "The statement has no transactions")
      .max(3000, "Import at most 3000 lines at a time"),
  })
  .refine((v) => v.periodEnd >= v.periodStart, { path: ["periodEnd"], message: "Period end is before the start" })
  .refine((v) => v.lines.every((l) => l.date >= v.periodStart && l.date <= v.periodEnd), {
    path: ["lines"],
    message: "Some transactions fall outside the statement period",
  });
export type BankStatementImportInput = z.output<typeof bankStatementImportSchema>;

export const bankMatchSchema = z.object({ statementLineId: uuidSchema, journalLineId: uuidSchema });
export const bankUnmatchSchema = z.object({ statementLineId: uuidSchema });
export const bankStatementIdSchema = z.object({ statementId: uuidSchema });
export const bankAdjustmentSchema = z.object({
  statementLineId: uuidSchema,
  counterAccountId: uuidSchema,
  memo: optionalText(200),
});
