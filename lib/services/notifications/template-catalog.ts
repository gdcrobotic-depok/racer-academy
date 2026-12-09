/**
 * Client-safe catalogue of editable templates: which (event, channel) pairs exist and
 * which variables each event's services provide. Variables are derived from the
 * built-in templates, so the editor can never offer a variable no service sends.
 */
import { placeholderNames } from "./render-template";
import { DEFAULT_TEMPLATES, type TemplateDefinition } from "./templates";
import type { NotificationChannelValue, NotificationEventValue, TemplateVars } from "./types";

export const EVENT_LABEL: Partial<Record<NotificationEventValue, string>> = {
  TRIAL_BOOKED: "Free trial booked",
  TRIAL_REMINDER_24H: "Trial reminder · 24 h before",
  TRIAL_REMINDER_2H: "Trial reminder · 2 h before",
  TRIAL_FOLLOW_UP: "Trial follow-up",
  ENROLLMENT_WELCOME: "Enrolment welcome",
  STUDENT_ABSENT: "Student absent",
  BADGE_AWARDED: "Badge awarded",
  INVOICE_ISSUED: "Invoice issued",
  INVOICE_DUE_SOON: "Invoice due soon",
  INVOICE_OVERDUE: "Invoice overdue",
  PAYMENT_RECEIVED: "Payment received",
};

export function allowedVariables(event: string): string[] {
  const names = new Set<string>();
  for (const t of DEFAULT_TEMPLATES.filter((d) => d.event === event)) {
    placeholderNames(t.body).forEach((n) => names.add(n));
    if (t.subject) placeholderNames(t.subject).forEach((n) => names.add(n));
  }
  return [...names].sort();
}

export function findCatalogEntry(event: string, channel: string, locale = "id"): TemplateDefinition | undefined {
  return DEFAULT_TEMPLATES.find((t) => t.event === event && t.channel === channel && t.locale === locale);
}

export function catalogEntries(): { event: NotificationEventValue; channel: NotificationChannelValue; locale: string }[] {
  return DEFAULT_TEMPLATES.map((t) => ({ event: t.event, channel: t.channel, locale: t.locale }));
}

/** Realistic sample values for previews. */
export const SAMPLE_VARS: TemplateVars = {
  parentName: "Ibu Sari",
  childName: "Raka",
  courseName: "LEGO SPIKE Robotics",
  branchName: "Bandung Dago",
  branchAddress: "Jl. Ir. H. Juanda No. 100, Bandung",
  trialDate: "Sabtu, 7 November 2026",
  trialTime: "09.00 WIB",
  manageUrl: "https://racer-academy.id/free-trial/confirmed/…",
  teacherFeedback: "Raka sangat fokus dan kreatif saat merakit robot.",
  recommendedCourse: "LEGO SPIKE Robotics",
  batchName: "Sabtu Pagi",
  startDate: "Sabtu, 14 November 2026",
  schedule: "Sab 09:00–10:30",
  studentCode: "RCR-BDG-0042",
  sessionDate: "Sabtu, 21 November 2026",
  sessionTime: "09.00 WIB",
  badgeName: "Robot Builder",
  invoiceNumber: "INV/BDG/202611/0007",
  amount: "Rp 650.000",
  dueDate: "Sabtu, 14 November 2026",
  payUrl: "https://racer-academy.id/pay/…",
  paidDate: "Senin, 9 November 2026",
};

/** Placeholders used in `text` that the event does not provide. */
export function unknownVariables(event: string, text: string): string[] {
  const allowed = new Set(allowedVariables(event));
  return placeholderNames(text).filter((n) => !allowed.has(n));
}
