/**
 * Pure helpers for a teacher's cross-branch week (client-safe, unit tested).
 */
import { hhmmToMinutes } from "@/lib/constants/operations";
import { addDaysToKey, dayOfWeekForKey } from "@/lib/utils/dates";

/** Monday of the week containing `dateKey` (weeks run Monday → Sunday). */
export function weekStartKey(dateKey: string): string {
  return addDaysToKey(dateKey, -((dayOfWeekForKey(dateKey) + 6) % 7));
}

export function weekKeys(mondayKey: string): string[] {
  return Array.from({ length: 7 }, (_, i) => addDaysToKey(mondayKey, i));
}

/** Column index (0 = Monday) for a JS day of week (0 = Sunday). */
export const mondayIndex = (dayOfWeek: number) => (dayOfWeek + 6) % 7;

export interface TimedEvent {
  id: string;
  branchCode: string;
  startsAt: string;
  endsAt: string;
}

export interface TightChange {
  fromId: string;
  toId: string;
  fromBranch: string;
  toBranch: string;
  /** Minutes between the end of one and the start of the next; negative = overlap. */
  gapMinutes: number;
}

/**
 * Back-to-back commitments at different branches with less than `minGapMinutes`
 * to travel. Same-branch sequences are fine; the DB already forbids true overlaps of
 * class sessions, but trial slots and classes can still collide across branches.
 */
export function findTightChanges(events: TimedEvent[], minGapMinutes = 60): TightChange[] {
  const sorted = [...events].sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
  const out: TightChange[] = [];
  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1]!;
    const curr = sorted[i]!;
    if (prev.branchCode === curr.branchCode) continue;
    const gapMinutes = Math.round((Date.parse(curr.startsAt) - Date.parse(prev.endsAt)) / 60_000);
    if (gapMinutes < minGapMinutes) {
      out.push({ fromId: prev.id, toId: curr.id, fromBranch: prev.branchCode, toBranch: curr.branchCode, gapMinutes });
    }
  }
  return out;
}

export interface WindowLike {
  dayOfWeek: number;
  startTime: string; // HH:MM
  endTime: string;
}

export interface CrossBranchClash {
  /** Index into the windows being saved. */
  index: number;
  branchCode: string;
  other: WindowLike;
}

/**
 * A teacher cannot be available at two branches at the same time. Touching windows
 * (12:00–13:00 then 13:00–14:00) do not clash; travel time is the teacher's call.
 */
export function crossBranchOverlaps(windows: WindowLike[], others: (WindowLike & { branchCode: string })[]): CrossBranchClash[] {
  const clashes: CrossBranchClash[] = [];
  windows.forEach((w, index) => {
    const start = hhmmToMinutes(w.startTime);
    const end = hhmmToMinutes(w.endTime);
    for (const o of others) {
      if (o.dayOfWeek !== w.dayOfWeek) continue;
      if (start < hhmmToMinutes(o.endTime) && hhmmToMinutes(o.startTime) < end) {
        clashes.push({ index, branchCode: o.branchCode, other: o });
      }
    }
  });
  return clashes;
}

/** Hours (one decimal) covered by events. */
export function totalHours(events: { startsAt: string; endsAt: string }[]): number {
  const minutes = events.reduce((s, e) => s + (Date.parse(e.endsAt) - Date.parse(e.startsAt)) / 60_000, 0);
  return Math.round(minutes / 6) / 10;
}
