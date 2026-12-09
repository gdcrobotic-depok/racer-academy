import type { LeadStatusValue } from "@/lib/constants/crm";
import { AppError } from "@/lib/utils/errors";

/**
 * CRM pipeline state machine.
 *   NEW → TRIAL_BOOKED → ATTENDED → CONVERTED
 *    ↘        ↘ (cancel/no-show → NEW)  ↘
 *     DROPPED ←──────────────────────────  (DROPPED → NEW reopens)
 */
export const LEAD_TRANSITIONS: Record<LeadStatusValue, readonly LeadStatusValue[]> = {
  NEW: ["TRIAL_BOOKED", "DROPPED"],
  TRIAL_BOOKED: ["ATTENDED", "NEW", "DROPPED"],
  ATTENDED: ["CONVERTED", "TRIAL_BOOKED", "DROPPED"],
  CONVERTED: [],
  DROPPED: ["NEW"],
};

/**
 * Moves a person may make directly on the board. The rest happen as a side effect of
 * a real business event, so the data behind the status always exists:
 *  - → TRIAL_BOOKED  only by booking a slot
 *  - → ATTENDED      only by recording the trial outcome
 *  - → CONVERTED     only through the enrolment wizard (Module 2)
 *  - TRIAL_BOOKED → NEW only by cancelling the booking
 */
export function isManualTransition(from: LeadStatusValue, to: LeadStatusValue): boolean {
  if (!canTransition(from, to)) return false;
  return to === "DROPPED" || (from === "DROPPED" && to === "NEW");
}

export function canTransition(from: LeadStatusValue, to: LeadStatusValue): boolean {
  return LEAD_TRANSITIONS[from].includes(to);
}

export function assertTransition(from: LeadStatusValue, to: LeadStatusValue): void {
  if (!canTransition(from, to)) {
    throw new AppError("CONFLICT", `A lead cannot move from ${from} to ${to}.`);
  }
}

/** Explains how to reach `to` when it cannot be set by hand (shown in the pipeline UI). */
export function manualTransitionHint(to: LeadStatusValue): string | null {
  switch (to) {
    case "TRIAL_BOOKED":
      return "Book a trial slot from the lead page.";
    case "ATTENDED":
      return "Record the trial outcome from the lead page.";
    case "CONVERTED":
      return "Use “Enrol as student” on the lead page.";
    case "NEW":
      return "Cancel the active trial booking to move the lead back to New.";
    default:
      return null;
  }
}
