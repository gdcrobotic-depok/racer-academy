/** Shared number formatting for finance charts (client-safe). */

const compact = new Intl.NumberFormat("id-ID", { notation: "compact", maximumFractionDigits: 1 });
const full = new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 });

/** Axis ticks: 0 / 500 rb / 1,2 jt — compact from a thousand up. */
export const compactIDR = (value: number) => (Math.abs(value) < 1000 ? String(value) : compact.format(value));
export const fullIDR = (value: number) => full.format(value);

const monthFmt = new Intl.DateTimeFormat("en-GB", { month: "short", timeZone: "UTC" });
const monthYearFmt = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });

/**
 * The part of Recharts' tooltip props our custom tooltips read. Recharts' own
 * TooltipContentProps<number, string> is not assignable to `content` (its formatter
 * is contravariant), so we accept this structural subset instead.
 */
export interface ChartTooltipProps {
  active?: boolean;
  payload?: ReadonlyArray<{ payload?: unknown }>;
  label?: unknown;
}

/** "2026-10" → "Oct" / "October 2026". */
export const shortMonth = (ym: string) => monthFmt.format(new Date(`${ym}-01T00:00:00Z`));
export const longMonth = (ym: string) => monthYearFmt.format(new Date(`${ym}-01T00:00:00Z`));
