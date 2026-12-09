/**
 * Pure billing arithmetic in whole rupiah. No Prisma, no I/O — unit tested.
 */
import type { BillingCycleValue, InvoiceStatusValue } from "@/lib/constants/billing";
import { addDaysToKey, addMonthsToKey } from "@/lib/utils/dates";

export interface LineInput {
  quantity: number;
  unitPrice: number;
  discount: number;
}

export function lineGross(line: LineInput): number {
  return Math.round(line.quantity * line.unitPrice);
}

/** Amount after line discount. A discount larger than the line is a caller bug. */
export function lineAmount(line: LineInput): number {
  const gross = lineGross(line);
  if (line.discount < 0 || line.discount > gross) throw new RangeError("Line discount must be between 0 and the line total");
  return gross - Math.round(line.discount);
}

export interface InvoiceTotals {
  subtotal: number;
  discountTotal: number;
  taxTotal: number;
  total: number;
}

/** Mirrors the DB check: total = subtotal − discount_total + tax_total. */
export function computeTotals(lines: LineInput[], taxRate = 0): InvoiceTotals {
  const subtotal = lines.reduce((s, l) => s + lineGross(l), 0);
  const discountTotal = lines.reduce((s, l) => s + Math.round(l.discount), 0);
  lines.forEach(lineAmount); // validates each line's discount
  const taxTotal = Math.round((subtotal - discountTotal) * taxRate);
  return { subtotal, discountTotal, taxTotal, total: subtotal - discountTotal + taxTotal };
}

export function percentOf(amount: number, percent: number): number {
  return Math.round((amount * percent) / 100);
}

/**
 * What is still owed: total − cash paid − non-cash settlements (credit notes,
 * write-offs, applied customer credit). Never negative.
 */
export function outstandingOf(inv: {
  total: { toString(): string } | number;
  amountPaid: { toString(): string } | number;
  creditedAmount?: { toString(): string } | number | null;
}): number {
  const n = (v: { toString(): string } | number | null | undefined) => (v === null || v === undefined ? 0 : Math.round(Number(v.toString())));
  return Math.max(0, n(inv.total) - n(inv.amountPaid) - n(inv.creditedAmount));
}

/** Status after a payment credit / refund. `amountPaid` = everything settled (cash + credits). */
export function statusForBalance(input: {
  total: number;
  amountPaid: number;
  dueDateKey: string;
  todayKey: string;
}): InvoiceStatusValue {
  if (input.amountPaid >= input.total) return "PAID";
  if (input.dueDateKey < input.todayKey) return "OVERDUE";
  return input.amountPaid > 0 ? "PARTIALLY_PAID" : "PENDING";
}

export interface BillingPeriod {
  periodStart: string;
  periodEnd: string | null;
  /** Start of the following period, or null when this was the last invoice. */
  nextBillingDate: string | null;
}

/**
 * Period covered by the invoice that starts at `periodStart`.
 * MONTHLY / TERM recur on `billingDay`; PACKAGE / ONE_TIME bill once.
 */
export function billingPeriod(input: {
  cycle: BillingCycleValue;
  periodStart: string;
  billingDay: number;
  termMonths?: number | null;
  endDate?: string | null;
}): BillingPeriod {
  const { periodStart, endDate } = input;

  if (input.cycle === "PACKAGE" || input.cycle === "ONE_TIME") {
    return { periodStart, periodEnd: endDate ?? null, nextBillingDate: null };
  }

  const months = input.cycle === "TERM" ? Math.max(1, input.termMonths ?? 3) : 1;
  const next = addMonthsToKey(periodStart, months, input.billingDay);
  let periodEnd = addDaysToKey(next, -1);
  let nextBillingDate: string | null = next;

  if (endDate) {
    if (periodEnd > endDate) periodEnd = endDate;
    if (next > endDate) nextBillingDate = null;
  }
  return { periodStart, periodEnd, nextBillingDate };
}

/** Billing day used for recurrence: the start day, capped at 28 so every month has it. */
export function billingDayFor(startDateKey: string): number {
  return Math.min(Number(startDateKey.slice(8, 10)), 28);
}

export interface ReminderStep {
  event: "INVOICE_DUE_SOON" | "INVOICE_OVERDUE";
  dateKey: string;
  key: string;
}

/** H-3 and H-0 "due soon", H+3 and H+7 "overdue" — only steps still in the future (or today). */
export function reminderSchedule(dueDateKey: string, todayKey: string): ReminderStep[] {
  const steps: ReminderStep[] = [
    { event: "INVOICE_DUE_SOON", dateKey: addDaysToKey(dueDateKey, -3), key: "due-3" },
    { event: "INVOICE_DUE_SOON", dateKey: dueDateKey, key: "due-0" },
    { event: "INVOICE_OVERDUE", dateKey: addDaysToKey(dueDateKey, 3), key: "due+3" },
    { event: "INVOICE_OVERDUE", dateKey: addDaysToKey(dueDateKey, 7), key: "due+7" },
  ];
  return steps.filter((s) => s.dateKey >= todayKey);
}
