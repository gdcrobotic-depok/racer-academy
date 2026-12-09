/** Client-safe CRM constants. Values mirror the Prisma enums. */

export const LEAD_STATUSES = ["NEW", "TRIAL_BOOKED", "ATTENDED", "CONVERTED", "DROPPED"] as const;
export type LeadStatusValue = (typeof LEAD_STATUSES)[number];

export const LEAD_STATUS_LABEL: Record<LeadStatusValue, string> = {
  NEW: "New lead",
  TRIAL_BOOKED: "Trial booked",
  ATTENDED: "Attended",
  CONVERTED: "Converted",
  DROPPED: "Dropped",
};

export const LEAD_SOURCES = [
  "WEBSITE",
  "WALK_IN",
  "REFERRAL",
  "INSTAGRAM",
  "FACEBOOK",
  "TIKTOK",
  "WHATSAPP",
  "SCHOOL_EVENT",
  "OTHER",
] as const;
export type LeadSourceValue = (typeof LEAD_SOURCES)[number];

/** Activity types staff can log by hand (others are written by the system). */
export const LEAD_NOTE_TYPES = ["NOTE", "CALL", "WHATSAPP", "EMAIL"] as const;
export type LeadNoteTypeValue = (typeof LEAD_NOTE_TYPES)[number];

export const LEAD_ACTIVITY_LABEL: Record<string, string> = {
  NOTE: "Note",
  CALL: "Call",
  WHATSAPP: "WhatsApp",
  EMAIL: "Email",
  STATUS_CHANGE: "Status change",
  TRIAL_BOOKED: "Trial booked",
  TRIAL_RESCHEDULED: "Trial rescheduled",
  TRIAL_CANCELLED: "Trial cancelled",
  CONVERTED: "Converted",
};

export const TRIAL_BOOKING_STATUS_LABEL: Record<string, string> = {
  BOOKED: "Booked",
  CONFIRMED: "Confirmed",
  ATTENDED: "Attended",
  NO_SHOW: "No-show",
  CANCELLED: "Cancelled",
  RESCHEDULED: "Rescheduled",
};

export const ACTIVE_TRIAL_STATUSES = ["BOOKED", "CONFIRMED"] as const;

/** Public booking must be at least this far ahead; staff may book any future slot. */
export const PUBLIC_MIN_BOOKING_LEAD_MINUTES = 120;

export const SKILL_ASSESSMENT_KEYS = ["logic", "creativity", "focus", "motorSkills"] as const;
export const SKILL_ASSESSMENT_LABEL: Record<(typeof SKILL_ASSESSMENT_KEYS)[number], string> = {
  logic: "Logic",
  creativity: "Creativity",
  focus: "Focus",
  motorSkills: "Motor skills",
};
