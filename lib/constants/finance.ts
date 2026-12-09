/** Client-safe accounting constants. Values mirror the Prisma enums. */

export const ACCOUNT_TYPES = ["ASSET", "LIABILITY", "EQUITY", "REVENUE", "EXPENSE"] as const;
export type AccountTypeValue = (typeof ACCOUNT_TYPES)[number];
export const ACCOUNT_TYPE_LABEL: Record<AccountTypeValue, string> = {
  ASSET: "Assets",
  LIABILITY: "Liabilities",
  EQUITY: "Equity",
  REVENUE: "Revenue",
  EXPENSE: "Expenses",
};

export const ACCOUNT_SUBTYPES = [
  "CURRENT_ASSET",
  "FIXED_ASSET",
  "CONTRA_ASSET",
  "CURRENT_LIABILITY",
  "LONG_TERM_LIABILITY",
  "EQUITY",
  "OPERATING_REVENUE",
  "CONTRA_REVENUE",
  "OTHER_INCOME",
  "COST_OF_SERVICE",
  "OPERATING_EXPENSE",
  "OTHER_EXPENSE",
] as const;
export type AccountSubtypeValue = (typeof ACCOUNT_SUBTYPES)[number];
export const ACCOUNT_SUBTYPE_LABEL: Record<AccountSubtypeValue, string> = {
  CURRENT_ASSET: "Current assets",
  FIXED_ASSET: "Fixed assets",
  CONTRA_ASSET: "Contra asset",
  CURRENT_LIABILITY: "Current liabilities",
  LONG_TERM_LIABILITY: "Long-term liabilities",
  EQUITY: "Equity",
  OPERATING_REVENUE: "Operating revenue",
  CONTRA_REVENUE: "Discounts",
  OTHER_INCOME: "Other income",
  COST_OF_SERVICE: "Cost of service",
  OPERATING_EXPENSE: "Operating expenses",
  OTHER_EXPENSE: "Other expenses",
};

export const CASH_FLOW_CATEGORIES = ["CASH_EQUIVALENT", "OPERATING", "INVESTING", "FINANCING"] as const;

export const JOURNAL_SOURCE_LABEL: Record<string, string> = {
  MANUAL: "Manual",
  INVOICE: "Invoice",
  PAYMENT: "Payment",
  REFUND: "Refund",
  EXPENSE: "Expense",
  REVENUE_RECOGNITION: "Revenue recognition",
  DEPRECIATION: "Depreciation",
  GATEWAY_PAYOUT: "Gateway payout",
  OPENING_BALANCE: "Opening balance",
  ADJUSTMENT: "Adjustment",
  REVERSAL: "Reversal",
  BILL: "Vendor bill",
  BILL_PAYMENT: "Bill payment",
  CREDIT_NOTE: "Credit note",
  WRITE_OFF: "Write-off",
  CUSTOMER_CREDIT: "Customer credit",
  CASH_TRANSFER: "Cash transfer",
  BANK_ADJUSTMENT: "Bank adjustment",
  SCHOOL_INVOICE: "School invoice",
  SCHOOL_PAYMENT: "School payment",
};

// ── A/P, A/R, cash management ───────────────────────────────────────────────────

export const BILL_STATUSES = ["DRAFT", "OPEN", "PARTIALLY_PAID", "PAID", "VOID"] as const;
export type BillStatusValue = (typeof BILL_STATUSES)[number];
export const BILL_STATUS_LABEL: Record<BillStatusValue, string> = {
  DRAFT: "Draft",
  OPEN: "Open",
  PARTIALLY_PAID: "Partially paid",
  PAID: "Paid",
  VOID: "Void",
};

export const AR_ADJUSTMENT_KINDS = ["CREDIT_NOTE", "WRITE_OFF", "CREDIT_APPLICATION", "CREDIT_REFUND"] as const;
export type ArAdjustmentKindValue = (typeof AR_ADJUSTMENT_KINDS)[number];
export const AR_ADJUSTMENT_KIND_LABEL: Record<ArAdjustmentKindValue, string> = {
  CREDIT_NOTE: "Credit note",
  WRITE_OFF: "Write-off",
  CREDIT_APPLICATION: "Credit applied",
  CREDIT_REFUND: "Credit refunded",
};
/** Document number prefix per adjustment kind (next_document_number). */
export const AR_ADJUSTMENT_PREFIX: Record<ArAdjustmentKindValue, string> = {
  CREDIT_NOTE: "CN",
  WRITE_OFF: "WO",
  CREDIT_APPLICATION: "CRA",
  CREDIT_REFUND: "CRF",
};
/** Journal source per adjustment kind. */
export const AR_ADJUSTMENT_SOURCE: Record<ArAdjustmentKindValue, "CREDIT_NOTE" | "WRITE_OFF" | "CUSTOMER_CREDIT"> = {
  CREDIT_NOTE: "CREDIT_NOTE",
  WRITE_OFF: "WRITE_OFF",
  CREDIT_APPLICATION: "CUSTOMER_CREDIT",
  CREDIT_REFUND: "CUSTOMER_CREDIT",
};

export const CASH_ACCOUNT_KINDS = ["CASH", "PETTY_CASH", "BANK", "GATEWAY"] as const;
export type CashAccountKindValue = (typeof CASH_ACCOUNT_KINDS)[number];
export const CASH_ACCOUNT_KIND_LABEL: Record<CashAccountKindValue, string> = {
  CASH: "Cash",
  PETTY_CASH: "Petty cash",
  BANK: "Bank",
  GATEWAY: "Payment gateway",
};

export const P_AND_L_VIEWS = ["single", "compare", "monthly", "branch"] as const;
export type PnlView = (typeof P_AND_L_VIEWS)[number];

/** Sources finance users may post (and reverse) by hand; the rest belong to the billing projection. */
export const MANUAL_JOURNAL_SOURCES = ["MANUAL", "ADJUSTMENT", "OPENING_BALANCE"] as const;
export const REVERSIBLE_SOURCES = ["MANUAL", "ADJUSTMENT", "OPENING_BALANCE", "GATEWAY_PAYOUT", "DEPRECIATION"] as const;

export const EXPENSE_STATUS_LABEL: Record<string, string> = {
  DRAFT: "Draft",
  APPROVED: "Approved (unpaid)",
  PAID: "Paid",
  VOID: "Void",
};

export const PERIOD_STATUS_LABEL: Record<string, string> = {
  OPEN: "Open",
  CLOSED: "Closed",
  LOCKED: "Locked",
};

export const MONTH_LABELS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;
