import { addDaysToKey, dayOfWeekForKey, zonedTimeToUtc } from "@/lib/utils/dates";

export interface AvailabilityWindow {
  dayOfWeek: number; // 0 = Sunday
  startMinute: number;
  endMinute: number;
}

export interface Interval {
  startsAt: Date;
  endsAt: Date;
}

export function overlaps(a: Interval, b: Interval): boolean {
  return a.startsAt < b.endsAt && b.startsAt < a.endsAt;
}

interface BuildOptions {
  fromDate: string; // YYYY-MM-DD in the branch zone
  toDate: string;
  windows: AvailabilityWindow[];
  durationMinutes: number;
  breakMinutes: number;
  timeZone: string;
  /** Candidates starting at or before this instant are dropped. */
  notBefore: Date;
}

/** Cuts weekly availability windows into back-to-back slots over a date range. */
export function buildSlotCandidates(opts: BuildOptions): Interval[] {
  const out: Interval[] = [];
  const step = opts.durationMinutes + opts.breakMinutes;

  for (let key = opts.fromDate; key <= opts.toDate; key = addDaysToKey(key, 1)) {
    const dow = dayOfWeekForKey(key);
    for (const w of opts.windows) {
      if (w.dayOfWeek !== dow) continue;
      for (let m = w.startMinute; m + opts.durationMinutes <= w.endMinute; m += step) {
        const startsAt = zonedTimeToUtc(key, m, opts.timeZone);
        if (startsAt <= opts.notBefore) continue;
        out.push({ startsAt, endsAt: new Date(startsAt.getTime() + opts.durationMinutes * 60_000) });
      }
    }
  }

  return out.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
}

/**
 * Drops candidates that overlap a busy interval or an earlier kept candidate
 * (overlapping availability windows would otherwise produce clashing slots).
 */
export function removeConflicts(candidates: Interval[], busy: Interval[]): Interval[] {
  const kept: Interval[] = [];
  for (const c of candidates) {
    if (busy.some((b) => overlaps(c, b))) continue;
    if (kept.some((k) => overlaps(c, k))) continue;
    kept.push(c);
  }
  return kept;
}
