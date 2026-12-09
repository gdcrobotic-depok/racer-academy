/** Client-safe constants for Module 2. Values mirror the Prisma enums. */
import { minutesToHHMM } from "@/lib/utils/dates";

export const DAY_LABELS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;
export const DAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
export const DAY_SHORT_ID = ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"] as const;

export const ATTENDANCE_STATUSES = ["PRESENT", "LATE", "ABSENT", "EXCUSED"] as const;
export type AttendanceStatusValue = (typeof ATTENDANCE_STATUSES)[number];
export const ATTENDANCE_LABEL: Record<AttendanceStatusValue, string> = {
  PRESENT: "Present",
  LATE: "Late",
  ABSENT: "Absent",
  EXCUSED: "Excused",
};

/** QR check-ins after this many minutes past the start are recorded as LATE. */
export const LATE_AFTER_MINUTES = 10;

export const SESSION_STATUS_LABEL: Record<string, string> = {
  SCHEDULED: "Scheduled",
  IN_PROGRESS: "In progress",
  COMPLETED: "Completed",
  CANCELLED: "Cancelled",
};

export const BATCH_STATUS_LABEL: Record<string, string> = {
  PLANNED: "Planned",
  OPEN: "Open",
  ONGOING: "Ongoing",
  COMPLETED: "Completed",
  CANCELLED: "Cancelled",
};

export const ENROLLMENT_STATUS_LABEL: Record<string, string> = {
  ACTIVE: "Active",
  PAUSED: "Paused",
  COMPLETED: "Completed",
  WITHDRAWN: "Withdrawn",
};

export const KIT_STATUSES = ["AVAILABLE", "ASSIGNED", "MAINTENANCE", "RETIRED", "LOST"] as const;
export const KIT_STATUS_LABEL: Record<string, string> = {
  AVAILABLE: "Available",
  ASSIGNED: "Assigned",
  MAINTENANCE: "Maintenance",
  RETIRED: "Retired",
  LOST: "Lost",
};
export const KIT_RETURN_CONDITIONS = ["GOOD", "FAIR", "DAMAGED"] as const;

export const PROGRESS_STATUSES = ["NOT_STARTED", "IN_PROGRESS", "SUBMITTED", "NEEDS_REVISION", "COMPLETED"] as const;
export type ProgressStatusValue = (typeof PROGRESS_STATUSES)[number];
export const PROGRESS_LABEL: Record<ProgressStatusValue, string> = {
  NOT_STARTED: "Not started",
  IN_PROGRESS: "In progress",
  SUBMITTED: "Submitted",
  NEEDS_REVISION: "Needs revision",
  COMPLETED: "Completed",
};

export const SKILL_CATEGORIES = [
  "BLOCK_CODING",
  "TEXT_CODING",
  "ROBOTIC_ASSEMBLY",
  "ELECTRONICS",
  "PROBLEM_SOLVING",
] as const;
export type SkillCategoryValue = (typeof SKILL_CATEGORIES)[number];
export const SKILL_CATEGORY_LABEL: Record<SkillCategoryValue, string> = {
  BLOCK_CODING: "Block coding",
  TEXT_CODING: "Text coding",
  ROBOTIC_ASSEMBLY: "Robotic assembly",
  ELECTRONICS: "Electronics",
  PROBLEM_SOLVING: "Problem solving",
};

export const BADGE_TIER_LABEL: Record<string, string> = {
  BRONZE: "Bronze",
  SILVER: "Silver",
  GOLD: "Gold",
  PLATINUM: "Platinum",
};

export const GUARDIAN_RELATIONSHIPS = ["MOTHER", "FATHER", "GUARDIAN", "GRANDPARENT", "OTHER"] as const;
export const GUARDIAN_RELATIONSHIP_LABEL: Record<(typeof GUARDIAN_RELATIONSHIPS)[number], string> = {
  MOTHER: "Mother",
  FATHER: "Father",
  GUARDIAN: "Guardian",
  GRANDPARENT: "Grandparent",
  OTHER: "Other",
};

export interface ScheduleRuleLike {
  dayOfWeek: number;
  startMinute: number;
  endMinute: number;
}

/** "Mon 15:00–16:30 · Thu 15:00–16:30" */
export function scheduleSummary(rules: ScheduleRuleLike[], days: readonly string[] = DAY_SHORT): string {
  return [...rules]
    .sort((a, b) => a.dayOfWeek - b.dayOfWeek || a.startMinute - b.startMinute)
    .map((r) => `${days[r.dayOfWeek]} ${minutesToHHMM(r.startMinute)}–${minutesToHHMM(r.endMinute)}`)
    .join(" · ");
}

export function hhmmToMinutes(value: string): number {
  const [h, m] = value.split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}
