/** Client-safe billing constants. Values mirror the Prisma enums. */

export const INVOICE_STATUSES = ["DRAFT", "PENDING", "PARTIALLY_PAID", "PAID", "OVERDUE", "VOID"] as const;
export type InvoiceStatusValue = (typeof INVOICE_STATUSES)[number];
export const INVOICE_STATUS_LABEL: Record<InvoiceStatusValue, string> = {
  DRAFT: "Draft",
  PENDING: "Pending",
  PARTIALLY_PAID: "Partially paid",
  PAID: "Paid",
  OVERDUE: "Overdue",
  VOID: "Void",
};
export const INVOICE_STATUS_LABEL_ID: Record<InvoiceStatusValue, string> = {
  DRAFT: "Draf",
  PENDING: "Menunggu pembayaran",
  PARTIALLY_PAID: "Dibayar sebagian",
  PAID: "Lunas",
  OVERDUE: "Lewat jatuh tempo",
  VOID: "Dibatalkan",
};
export const PAYABLE_INVOICE_STATUSES: InvoiceStatusValue[] = ["PENDING", "PARTIALLY_PAID", "OVERDUE"];

export const BILLING_CYCLES = ["MONTHLY", "TERM", "PACKAGE", "ONE_TIME"] as const;
export type BillingCycleValue = (typeof BILLING_CYCLES)[number];
export const BILLING_CYCLE_LABEL: Record<BillingCycleValue, string> = {
  MONTHLY: "Monthly subscription",
  TERM: "Term package (N months)",
  PACKAGE: "Session package",
  ONE_TIME: "One-time",
};

export const INVOICE_ITEM_TYPES = ["TUITION", "REGISTRATION", "KIT_SALE", "KIT_RENTAL", "EVENT_FEE", "DISCOUNT", "OTHER"] as const;
export type InvoiceItemTypeValue = (typeof INVOICE_ITEM_TYPES)[number];
export const INVOICE_ITEM_LABEL: Record<InvoiceItemTypeValue, string> = {
  TUITION: "Tuition",
  REGISTRATION: "Registration fee",
  KIT_SALE: "Kit sale",
  KIT_RENTAL: "Kit rental",
  EVENT_FEE: "Competition / event",
  DISCOUNT: "Discount",
  OTHER: "Other",
};

/** Methods a parent can choose on the pay page (gateway-hosted). */
export const GATEWAY_METHODS = ["QRIS", "VIRTUAL_ACCOUNT", "E_WALLET", "CREDIT_CARD"] as const;
export type GatewayMethodValue = (typeof GATEWAY_METHODS)[number];
export const GATEWAY_METHOD_LABEL: Record<GatewayMethodValue, { title: string; hint: string }> = {
  QRIS: { title: "QRIS", hint: "Scan dengan aplikasi bank atau e-wallet apa pun" },
  VIRTUAL_ACCOUNT: { title: "Virtual Account", hint: "BCA, BNI, BRI, Mandiri, Permata" },
  E_WALLET: { title: "E-wallet", hint: "GoPay, ShopeePay, OVO, DANA" },
  CREDIT_CARD: { title: "Kartu kredit/debit", hint: "Visa, Mastercard, JCB" },
};

export const MANUAL_METHODS = ["CASH", "BANK_TRANSFER"] as const;
export const PAYMENT_METHOD_LABEL: Record<string, string> = {
  QRIS: "QRIS",
  VIRTUAL_ACCOUNT: "Virtual account",
  CREDIT_CARD: "Card",
  E_WALLET: "E-wallet",
  BANK_TRANSFER: "Bank transfer",
  CASH: "Cash",
};

export const PAYMENT_STATUS_LABEL: Record<string, string> = {
  PENDING: "Pending",
  SUCCEEDED: "Succeeded",
  FAILED: "Failed",
  EXPIRED: "Expired",
  CANCELLED: "Cancelled",
  REFUNDED: "Refunded",
};

export const SUBSCRIPTION_STATUS_LABEL: Record<string, string> = {
  ACTIVE: "Active",
  PAUSED: "Paused",
  CANCELLED: "Cancelled",
  ENDED: "Ended",
};

/** Recurring invoices are issued this many days before the period starts. */
export const BILL_AHEAD_DAYS = 7;
/** Gateway checkout links stay valid for this long. */
export const CHARGE_EXPIRY_MINUTES = 24 * 60;
