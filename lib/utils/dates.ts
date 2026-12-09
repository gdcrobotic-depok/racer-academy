/**
 * Timezone helpers built on Intl (no extra dependency). Indonesian zones have no DST,
 * but the conversion below is correct for DST zones as well.
 * A "date key" is a calendar date string in the branch's zone: "YYYY-MM-DD".
 */

export const DEFAULT_TIMEZONE = "Asia/Jakarta";

const ZONE_LABELS: Record<string, string> = {
  "Asia/Jakarta": "WIB",
  "Asia/Pontianak": "WIB",
  "Asia/Makassar": "WITA",
  "Asia/Jayapura": "WIT",
};

export function timezoneLabel(timeZone: string): string {
  return ZONE_LABELS[timeZone] ?? timeZone;
}

function parseKey(key: string): [number, number, number] {
  const [y, m, d] = key.split("-").map(Number);
  if (!y || !m || !d) throw new Error(`Invalid date key: ${key}`);
  return [y, m, d];
}

/** Offset (ms) of `timeZone` from UTC at instant `at`. */
function zoneOffsetMs(timeZone: string, at: number): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(at));
  const get = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((p) => p.type === type)?.value);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return asUtc - Math.floor(at / 1000) * 1000;
}

/** Wall-clock time (date key + minutes from midnight) in `timeZone` → UTC instant. */
export function zonedTimeToUtc(dateKey: string, minuteOfDay: number, timeZone: string): Date {
  const [y, m, d] = parseKey(dateKey);
  const wallAsUtc = Date.UTC(y, m - 1, d, 0, minuteOfDay);
  let ts = wallAsUtc - zoneOffsetMs(timeZone, wallAsUtc);
  const corrected = wallAsUtc - zoneOffsetMs(timeZone, ts);
  if (corrected !== ts) ts = corrected;
  return new Date(ts);
}

export function dateKeyInZone(date: Date | string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(date));
}

export function addDaysToKey(key: string, days: number): string {
  const [y, m, d] = parseKey(key);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/**
 * Adds calendar months. The day is `anchorDay` (defaults to the key's own day),
 * clamped to the target month's length: 2026-01-31 +1 → 2026-02-28.
 */
export function addMonthsToKey(key: string, months: number, anchorDay?: number): string {
  const [y, m, d] = parseKey(key);
  const first = new Date(Date.UTC(y, m - 1 + months, 1));
  const daysInMonth = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  return new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), Math.min(anchorDay ?? d, daysInMonth)))
    .toISOString()
    .slice(0, 10);
}

/** @db.Date values arrive as UTC-midnight Dates. */
export function dateKeyOfDateColumn(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function dateFromKey(key: string): Date {
  parseKey(key);
  return new Date(`${key}T00:00:00Z`);
}

/** 0 = Sunday … 6 = Saturday, for the calendar date itself (zone-independent). */
export function dayOfWeekForKey(key: string): number {
  const [y, m, d] = parseKey(key);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function daysBetweenKeys(from: string, to: string): number {
  const [y1, m1, d1] = parseKey(from);
  const [y2, m2, d2] = parseKey(to);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86_400_000);
}

export function formatDate(date: Date | string, timeZone: string, locale = "id-ID"): string {
  return new Intl.DateTimeFormat(locale, {
    timeZone,
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(new Date(date));
}

export function formatShortDate(date: Date | string, timeZone: string, locale = "id-ID"): string {
  return new Intl.DateTimeFormat(locale, { timeZone, weekday: "short", day: "numeric", month: "short" }).format(
    new Date(date),
  );
}

export function formatTime(date: Date | string, timeZone: string, locale = "id-ID"): string {
  return new Intl.DateTimeFormat(locale, { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(
    new Date(date),
  );
}

export function formatDateTime(date: Date | string, timeZone: string, locale = "id-ID"): string {
  return `${formatShortDate(date, timeZone, locale)}, ${formatTime(date, timeZone, locale)} ${timezoneLabel(timeZone)}`;
}

/** Minutes since local midnight of an instant in `timeZone` (0–1439). */
export function minuteOfDayInZone(date: Date | string, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(
    new Date(date),
  );
  const get = (type: "hour" | "minute") => Number(parts.find((p) => p.type === type)?.value ?? 0);
  return get("hour") * 60 + get("minute");
}

export function minutesToHHMM(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}
