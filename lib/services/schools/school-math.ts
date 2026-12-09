/**
 * Pure arithmetic for school programmes (B2B extracurricular): billing periods,
 * instalments, proration, pipeline forecast. Whole rupiah, YYYY-MM-DD keys — unit tested.
 */
import { DEAL_STAGE_PROBABILITY, DEAL_STAGES, type DealStageValue } from "@/lib/constants/schools";

const DAY = 86_400_000;
const ms = (key: string) => Date.parse(`${key}T00:00:00Z`);
const keyOf = (t: number) => new Date(t).toISOString().slice(0, 10);

export function addDays(key: string, days: number) {
  return keyOf(ms(key) + days * DAY);
}

/** Inclusive day count between two keys. */
export function daysInclusive(fromKey: string, toKey: string) {
  return Math.round((ms(toKey) - ms(fromKey)) / DAY) + 1;
}

export function monthStart(key: string) {
  return `${key.slice(0, 7)}-01`;
}

export function monthEnd(key: string) {
  const d = new Date(ms(monthStart(key)));
  d.setUTCMonth(d.getUTCMonth() + 1);
  return keyOf(d.getTime() - DAY);
}

export function addMonths(key: string, months: number) {
  const d = new Date(ms(monthStart(key)));
  d.setUTCMonth(d.getUTCMonth() + months);
  return keyOf(d.getTime());
}

export interface BillingPeriod {
  periodKey: string;
  periodStart: string;
  periodEnd: string;
  /** Share of the full month covered (1 for whole months). */
  fraction: number;
  daysCovered: number;
  daysInMonth: number;
}

/** Calendar months a contract touches, clipped to its dates. */
export function contractMonths(startKey: string, endKey: string): BillingPeriod[] {
  const out: BillingPeriod[] = [];
  for (let m = monthStart(startKey); m <= endKey; m = addMonths(m, 1)) {
    const periodStart = m < startKey ? startKey : m;
    const end = monthEnd(m);
    const periodEnd = end > endKey ? endKey : end;
    const daysInMonth = daysInclusive(m, end);
    const daysCovered = daysInclusive(periodStart, periodEnd);
    out.push({ periodKey: m.slice(0, 7), periodStart, periodEnd, daysCovered, daysInMonth, fraction: daysCovered / daysInMonth });
  }
  return out;
}

/** Monthly per-student charge: billed for max(active roster, contractual minimum), prorated for partial months. */
export function monthlyCharge(input: { activeStudents: number; minStudents: number; pricePerStudent: number; fraction: number }) {
  const billedStudents = Math.max(input.activeStudents, input.minStudents);
  const amount = Math.round(billedStudents * input.pricePerStudent * Math.min(1, Math.max(0, input.fraction)));
  return { billedStudents, amount };
}

export interface Instalment {
  periodKey: string;
  number: number;
  issueDate: string;
  periodStart: string;
  periodEnd: string;
  amount: number;
}

/**
 * Splits a flat term fee into `count` instalments spread evenly over the contract months.
 * Instalment 1 is issued on the start date, the rest on the first day of their month; the
 * last one absorbs rounding so the total is exact.
 */
export function instalmentPlan(input: { startKey: string; endKey: string; flatFee: number; count: number }): Instalment[] {
  const months = contractMonths(input.startKey, input.endKey);
  const n = Math.max(1, Math.min(input.count, months.length));
  const base = Math.floor(input.flatFee / n);
  const plan: Instalment[] = [];
  for (let i = 0; i < n; i++) {
    const first = Math.floor((i * months.length) / n);
    const last = Math.floor(((i + 1) * months.length) / n) - 1;
    plan.push({
      periodKey: `I${i + 1}`,
      number: i + 1,
      issueDate: months[first]!.periodStart,
      periodStart: months[first]!.periodStart,
      periodEnd: months[last]!.periodEnd,
      amount: i === n - 1 ? input.flatFee - base * (n - 1) : base,
    });
  }
  return plan;
}

export const taxOf = (subtotal: number, percent: number) => Math.round((subtotal * percent) / 100);

/** Status after settlement. */
export function schoolInvoiceStatus(total: number, settled: number): "OPEN" | "PARTIALLY_PAID" | "PAID" {
  if (settled >= total) return "PAID";
  return settled > 0 ? "PARTIALLY_PAID" : "OPEN";
}

/** Occurrences of the given weekdays (0 = Sunday) between two keys, inclusive. */
export function countSessions(startKey: string, endKey: string, weekdays: number[]) {
  if (endKey < startKey || weekdays.length === 0) return 0;
  const days = daysInclusive(startKey, endKey);
  const startDow = new Date(ms(startKey)).getUTCDay();
  let count = 0;
  for (const wd of new Set(weekdays)) {
    const offset = (wd - startDow + 7) % 7;
    if (offset < days) count += Math.floor((days - 1 - offset) / 7) + 1;
  }
  return count;
}

/** Contract value for the term: flat fee, or price × students × (fractional) months. */
export function contractValue(c: {
  pricingModel: "PER_STUDENT_MONTHLY" | "FLAT_PER_TERM";
  startKey: string;
  endKey: string;
  pricePerStudent: number;
  flatFee: number;
  students: number;
  minStudents: number;
}) {
  if (c.pricingModel === "FLAT_PER_TERM") return c.flatFee;
  return contractMonths(c.startKey, c.endKey).reduce(
    (s, m) => s + monthlyCharge({ activeStudents: c.students, minStudents: c.minStudents, pricePerStudent: c.pricePerStudent, fraction: m.fraction }).amount,
    0,
  );
}

// ── Pipeline ────────────────────────────────────────────────────────────────────

export interface DealLike {
  stage: DealStageValue;
  expectedValue: number;
}

export function pipelineSummary(deals: DealLike[]) {
  const stages = DEAL_STAGES.map((stage) => {
    const inStage = deals.filter((d) => d.stage === stage);
    const value = inStage.reduce((s, d) => s + d.expectedValue, 0);
    return { stage, count: inStage.length, value, weighted: Math.round(value * DEAL_STAGE_PROBABILITY[stage]) };
  });
  const open = stages.filter((s) => s.stage !== "WON" && s.stage !== "LOST");
  const won = stages.find((s) => s.stage === "WON")!;
  const lost = stages.find((s) => s.stage === "LOST")!;
  const closed = won.count + lost.count;
  return {
    stages,
    openCount: open.reduce((s, x) => s + x.count, 0),
    openValue: open.reduce((s, x) => s + x.value, 0),
    weightedValue: open.reduce((s, x) => s + x.weighted, 0),
    wonCount: won.count,
    wonValue: won.value,
    lostCount: lost.count,
    /** won ÷ (won + lost); null until something has closed. */
    winRate: closed === 0 ? null : won.count / closed,
  };
}

/** Funnel conversion: share of deals that ever reached each stage (by current stage order). */
export function funnel(deals: { stage: DealStageValue; reachedDemo: boolean }[]) {
  const total = deals.length;
  const demo = deals.filter((d) => d.reachedDemo || ["DEMO_DONE", "PROPOSAL", "NEGOTIATION", "WON"].includes(d.stage)).length;
  const proposal = deals.filter((d) => ["PROPOSAL", "NEGOTIATION", "WON"].includes(d.stage)).length;
  const won = deals.filter((d) => d.stage === "WON").length;
  return [
    { label: "Leads", count: total },
    { label: "Demo held", count: demo },
    { label: "Proposal", count: proposal },
    { label: "Won", count: won },
  ];
}
