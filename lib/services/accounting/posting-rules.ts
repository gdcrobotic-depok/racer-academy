/**
 * Posting rules: business documents → balanced journal lines (whole rupiah).
 * Pure functions; accounts are referenced by COA `systemKey` (or an explicit id).
 *
 *   Invoice issued          Dr A/R                       Cr revenue by line type (+ Cr tax payable)
 *                           Dr discounts (contra-rev.)   — monthly/one-off tuition & other lines
 *                           Term-package tuition         Cr deferred tuition (recognised monthly)
 *                           Kit sale with known cost     Dr COGS / Cr kit inventory
 *   Payment received        Dr cash | bank | gateway clearing   Cr A/R (applied) + Cr customer credit (overpaid)
 *                           Gateway fee                  Dr gateway fees / Cr gateway clearing
 *   Refund                  mirror of the receipt (fees are not refunded by gateways)
 *   Revenue recognition     Dr deferred tuition / Cr term tuition revenue
 *   Expense approved        Dr expense (+ Dr prepaid tax) / Cr A/P
 *   Expense paid            Dr A/P / Cr cash or bank
 *   Gateway payout          Dr bank (net) + Dr gateway fees / Cr gateway clearing (gross)
 *   Vendor bill approved    Dr expense/asset lines (+ Dr prepaid tax) / Cr A/P
 *   Vendor bill paid        Dr A/P / Cr cash or bank
 *   Credit note             Dr discounts (contra-rev.) / Cr A/R
 *   Write-off               Dr bad-debt expense / Cr A/R
 *   Customer credit applied Dr customer credit / Cr A/R;  refunded: Dr customer credit / Cr cash or bank
 *   Cash transfer           Dr destination (+ Dr bank charges) / Cr source
 *   Bank adjustment         money in: Dr bank / Cr income;  money out: Dr expense / Cr bank
 */

export type AccountRef = { systemKey: string } | { accountId: string };

export interface LineSpec {
  account: AccountRef;
  debit: number;
  credit: number;
  memo?: string;
}

const key = (systemKey: string): AccountRef => ({ systemKey });
const dr = (account: AccountRef, amount: number, memo?: string): LineSpec => ({ account, debit: amount, credit: 0, memo });
const cr = (account: AccountRef, amount: number, memo?: string): LineSpec => ({ account, debit: 0, credit: amount, memo });

export function refId(ref: AccountRef): string {
  return "systemKey" in ref ? `key:${ref.systemKey}` : `id:${ref.accountId}`;
}

/** Drops zero lines and merges lines hitting the same account on the same side. */
export function compact(lines: LineSpec[]): LineSpec[] {
  const out = new Map<string, LineSpec>();
  for (const l of lines) {
    const amount = Math.round(l.debit || l.credit);
    if (amount <= 0) continue;
    const side = l.debit > 0 ? "D" : "C";
    const k = `${refId(l.account)}:${side}`;
    const prev = out.get(k);
    if (prev) {
      if (side === "D") prev.debit += amount;
      else prev.credit += amount;
    } else {
      out.set(k, { ...l, debit: side === "D" ? amount : 0, credit: side === "C" ? amount : 0 });
    }
  }
  return [...out.values()];
}

export function assertBalanced(lines: LineSpec[]): void {
  const debit = lines.reduce((s, l) => s + l.debit, 0);
  const credit = lines.reduce((s, l) => s + l.credit, 0);
  if (lines.length < 2 || debit !== credit || debit <= 0) {
    throw new Error(`Unbalanced journal: debit ${debit}, credit ${credit}, lines ${lines.length}`);
  }
}

// ── Invoices ────────────────────────────────────────────────────────────────────

export type InvoiceItemKind = "TUITION" | "REGISTRATION" | "KIT_SALE" | "KIT_RENTAL" | "EVENT_FEE" | "DISCOUNT" | "OTHER";

const REVENUE_KEY: Record<Exclude<InvoiceItemKind, "TUITION">, string> = {
  REGISTRATION: "REV_REGISTRATION",
  KIT_SALE: "REV_KIT_SALES",
  KIT_RENTAL: "REV_KIT_RENTAL",
  EVENT_FEE: "REV_EVENTS",
  DISCOUNT: "OTHER_INCOME",
  OTHER: "OTHER_INCOME",
};

export interface InvoicePostingInput {
  items: {
    type: InvoiceItemKind;
    gross: number;
    discount: number;
    amount: number;
    revenueAccountId: string | null;
    /** Cost of the kit sold (KIT_SALE with a linked kit), 0 if unknown. */
    cost: number;
  }[];
  taxTotal: number;
  /** MONTHLY → earned now; TERM → deferred; OTHER (package, one-time, manual) → earned now. */
  tuitionMode: "MONTHLY" | "TERM" | "OTHER";
}

/**
 * Tuition billed without a subscription (manual invoice): a charge of this amount or more is a
 * term package, anything below it is a monthly fee. Registration fees use their own line type.
 */
export const TERM_PACKAGE_THRESHOLD = 1_000_000;

function tuitionRevenueKey(mode: InvoicePostingInput["tuitionMode"], amount: number): string {
  if (mode === "MONTHLY") return "REV_TUITION_MONTHLY";
  if (mode === "TERM") return "REV_TUITION_TERM";
  return amount >= TERM_PACKAGE_THRESHOLD ? "REV_TUITION_TERM" : "REV_TUITION_MONTHLY";
}

export function invoicePosting(input: InvoicePostingInput): LineSpec[] {
  const total = input.items.reduce((s, i) => s + i.amount, 0) + input.taxTotal;
  const lines: LineSpec[] = [dr(key("AR_TUITION"), total)];

  for (const item of input.items) {
    if (item.type === "TUITION" && input.tuitionMode === "TERM" && !item.revenueAccountId) {
      lines.push(cr(key("DEFERRED_TUITION"), item.amount, "Term package — recognised monthly"));
      continue;
    }
    const revenue: AccountRef = item.revenueAccountId
      ? { accountId: item.revenueAccountId }
      : key(item.type === "TUITION" ? tuitionRevenueKey(input.tuitionMode, item.amount) : REVENUE_KEY[item.type]);
    lines.push(cr(revenue, item.gross));
    if (item.discount > 0) lines.push(dr(key("REV_DISCOUNTS"), item.discount));
    if (item.type === "KIT_SALE" && item.cost > 0) {
      lines.push(dr(key("COGS_KITS"), item.cost), cr(key("INVENTORY_KITS"), item.cost));
    }
  }
  if (input.taxTotal > 0) lines.push(cr(key("TAX_PAYABLE"), input.taxTotal));
  return compact(lines);
}

// ── Payments & refunds ──────────────────────────────────────────────────────────

export interface PaymentPostingInput {
  provider: "MIDTRANS" | "XENDIT" | "MOCK" | "MANUAL";
  method: string;
  amount: number;
  overpaid: number;
  fee: number;
}

export function receiptAccount(provider: PaymentPostingInput["provider"], method: string): AccountRef {
  if (provider !== "MANUAL") return key("GATEWAY_CLEARING");
  return key(method === "CASH" ? "CASH_ON_HAND" : "BANK_OPERATING");
}

export function paymentPosting(p: PaymentPostingInput): LineSpec[] {
  const applied = p.amount - p.overpaid;
  return compact([
    dr(receiptAccount(p.provider, p.method), p.amount),
    cr(key("AR_TUITION"), applied),
    cr(key("CUSTOMER_CREDIT"), p.overpaid, "Overpayment — refund or credit"),
    dr(key("EXP_GATEWAY_FEES"), p.fee, "Gateway MDR"),
    cr(key("GATEWAY_CLEARING"), p.fee, "Gateway MDR"),
  ]);
}

export function refundPosting(p: Omit<PaymentPostingInput, "fee">): LineSpec[] {
  const applied = p.amount - p.overpaid;
  return compact([
    dr(key("AR_TUITION"), applied),
    dr(key("CUSTOMER_CREDIT"), p.overpaid),
    cr(receiptAccount(p.provider, p.method), p.amount),
  ]);
}

// ── Revenue recognition ─────────────────────────────────────────────────────────

/**
 * Cumulative revenue earned on a term package by `asOf` (straight-line by days,
 * inclusive), never more than the deferred amount.
 */
export function earnedToDate(deferred: number, periodStart: string, periodEnd: string, asOf: string): number {
  if (asOf < periodStart) return 0;
  if (asOf >= periodEnd) return deferred;
  const day = 86_400_000;
  const total = (Date.parse(`${periodEnd}T00:00:00Z`) - Date.parse(`${periodStart}T00:00:00Z`)) / day + 1;
  const elapsed = (Date.parse(`${asOf}T00:00:00Z`) - Date.parse(`${periodStart}T00:00:00Z`)) / day + 1;
  return Math.min(deferred, Math.round((deferred * elapsed) / total));
}

export function recognitionPosting(amount: number): LineSpec[] {
  return amount > 0
    ? [dr(key("DEFERRED_TUITION"), amount), cr(key("REV_TUITION_TERM"), amount)]
    : amount < 0
      ? [dr(key("REV_TUITION_TERM"), -amount), cr(key("DEFERRED_TUITION"), -amount)]
      : [];
}

// ── Expenses ────────────────────────────────────────────────────────────────────

export function expenseAccrualPosting(e: { categoryAccountId: string; amount: number; tax: number }): LineSpec[] {
  return compact([
    dr({ accountId: e.categoryAccountId }, e.amount),
    dr(key("TAX_PREPAID"), e.tax, "Input tax"),
    cr(key("AP"), e.amount + e.tax),
  ]);
}

export function expensePaymentPosting(e: { paymentAccountId: string; total: number }): LineSpec[] {
  return compact([dr(key("AP"), e.total), cr({ accountId: e.paymentAccountId }, e.total)]);
}

// ── Gateway settlement ──────────────────────────────────────────────────────────

export function gatewayPayoutPosting(p: { gross: number; fee: number; bankAccountId: string }): LineSpec[] {
  return compact([
    dr({ accountId: p.bankAccountId }, p.gross - p.fee, "Gateway settlement"),
    dr(key("EXP_GATEWAY_FEES"), p.fee, "Gateway MDR"),
    cr(key("GATEWAY_CLEARING"), p.gross),
  ]);
}

// ── Accounts payable ────────────────────────────────────────────────────────────

export function billPosting(b: { lines: { accountId: string; amount: number; memo?: string }[]; tax: number }): LineSpec[] {
  const total = b.lines.reduce((s, l) => s + l.amount, 0) + b.tax;
  return compact([
    ...b.lines.map((l) => dr({ accountId: l.accountId }, l.amount, l.memo)),
    dr(key("TAX_PREPAID"), b.tax, "PPN masukan"),
    cr(key("AP"), total),
  ]);
}

export function billPaymentPosting(p: { paymentAccountId: string; amount: number }): LineSpec[] {
  return compact([dr(key("AP"), p.amount), cr({ accountId: p.paymentAccountId }, p.amount)]);
}

// ── Accounts receivable adjustments ─────────────────────────────────────────────

type ArAdjustmentKindValue = "CREDIT_NOTE" | "WRITE_OFF" | "CREDIT_APPLICATION" | "CREDIT_REFUND";

export function arAdjustmentPosting(a: { kind: ArAdjustmentKindValue; amount: number; cashAccountId?: string | null }): LineSpec[] {
  switch (a.kind) {
    case "CREDIT_NOTE":
      return compact([dr(key("REV_DISCOUNTS"), a.amount, "Credit note"), cr(key("AR_TUITION"), a.amount)]);
    case "WRITE_OFF":
      return compact([dr(key("EXP_BAD_DEBT"), a.amount, "Written off"), cr(key("AR_TUITION"), a.amount)]);
    case "CREDIT_APPLICATION":
      return compact([dr(key("CUSTOMER_CREDIT"), a.amount, "Credit applied"), cr(key("AR_TUITION"), a.amount)]);
    case "CREDIT_REFUND":
      if (!a.cashAccountId) throw new Error("A refund needs the cash/bank account it is paid from");
      return compact([dr(key("CUSTOMER_CREDIT"), a.amount, "Credit refunded"), cr({ accountId: a.cashAccountId }, a.amount)]);
  }
}

// ── Cash management ─────────────────────────────────────────────────────────────

export function cashTransferPosting(t: { fromAccountId: string; toAccountId: string; amount: number; fee: number }): LineSpec[] {
  if (t.fromAccountId === t.toAccountId) throw new Error("Transfer needs two different accounts");
  return compact([
    dr({ accountId: t.toAccountId }, t.amount),
    dr(key("EXP_BANK_CHARGES"), t.fee, "Transfer fee"),
    cr({ accountId: t.fromAccountId }, t.amount + t.fee),
  ]);
}

/** `amount` as on the bank statement: + money in, − money out. */
export function bankAdjustmentPosting(a: { bankAccountId: string; counterAccountId: string; amount: number; memo?: string }): LineSpec[] {
  if (a.amount === 0) throw new Error("Adjustment amount cannot be zero");
  const value = Math.abs(a.amount);
  return a.amount > 0
    ? compact([dr({ accountId: a.bankAccountId }, value, a.memo), cr({ accountId: a.counterAccountId }, value, a.memo)])
    : compact([dr({ accountId: a.counterAccountId }, value, a.memo), cr({ accountId: a.bankAccountId }, value, a.memo)]);
}

// ── Schools (B2B extracurricular) ───────────────────────────────────────────────

/** Invoice to a school: A/R schools against extracurricular revenue (+ PPN keluaran). */
export function schoolInvoicePosting(i: { subtotal: number; tax: number }): LineSpec[] {
  return compact([
    dr(key("AR_SCHOOLS"), i.subtotal + i.tax),
    cr(key("REV_EXTRACURRICULAR"), i.subtotal),
    cr(key("TAX_PAYABLE"), i.tax, "PPN keluaran"),
  ]);
}

/** Receipt from a school; PPh 23 withheld by the school is a prepaid tax credit. */
export function schoolPaymentPosting(p: { depositAccountId: string; amount: number; withholding: number }): LineSpec[] {
  return compact([
    dr({ accountId: p.depositAccountId }, p.amount),
    dr(key("TAX_PREPAID"), p.withholding, "PPh 23 dipotong sekolah"),
    cr(key("AR_SCHOOLS"), p.amount + p.withholding),
  ]);
}

/** Debits ↔ credits — used for reversals. */
export function reverseLines<T extends { debit: number; credit: number }>(lines: T[]): T[] {
  return lines.map((l) => ({ ...l, debit: l.credit, credit: l.debit }));
}
