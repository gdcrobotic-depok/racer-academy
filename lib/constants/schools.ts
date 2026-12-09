import type { BadgeVariant } from "@/components/ui/badge";

export const SCHOOL_LEVELS = ["PAUD_TK", "SD", "SMP", "SMA_SMK", "OTHER"] as const;
export type SchoolLevelValue = (typeof SCHOOL_LEVELS)[number];
export const SCHOOL_LEVEL_LABEL: Record<SchoolLevelValue, string> = { PAUD_TK: "PAUD / TK", SD: "SD", SMP: "SMP", SMA_SMK: "SMA / SMK", OTHER: "Other" };

export const DEAL_STAGES = ["NEW", "CONTACTED", "DEMO_SCHEDULED", "DEMO_DONE", "PROPOSAL", "NEGOTIATION", "WON", "LOST"] as const;
export type DealStageValue = (typeof DEAL_STAGES)[number];
export const OPEN_DEAL_STAGES = DEAL_STAGES.filter((s) => s !== "WON" && s !== "LOST");
export const DEAL_STAGE_LABEL: Record<DealStageValue, string> = {
  NEW: "New lead",
  CONTACTED: "Contacted",
  DEMO_SCHEDULED: "Demo scheduled",
  DEMO_DONE: "Demo done",
  PROPOSAL: "Proposal sent",
  NEGOTIATION: "Negotiation",
  WON: "Won",
  LOST: "Lost",
};
/** Win probability per stage — weights the pipeline forecast. */
export const DEAL_STAGE_PROBABILITY: Record<DealStageValue, number> = {
  NEW: 0.1,
  CONTACTED: 0.2,
  DEMO_SCHEDULED: 0.35,
  DEMO_DONE: 0.5,
  PROPOSAL: 0.6,
  NEGOTIATION: 0.8,
  WON: 1,
  LOST: 0,
};
export const DEAL_STAGE_TONE: Record<DealStageValue, BadgeVariant> = {
  NEW: "outline",
  CONTACTED: "outline",
  DEMO_SCHEDULED: "info",
  DEMO_DONE: "info",
  PROPOSAL: "warning",
  NEGOTIATION: "warning",
  WON: "success",
  LOST: "destructive",
};

export const SCHOOL_ACTIVITY_TYPES = ["NOTE", "CALL", "MEETING", "WHATSAPP", "EMAIL", "STAGE_CHANGE", "DEMO", "CONTRACT"] as const;
export type SchoolActivityTypeValue = (typeof SCHOOL_ACTIVITY_TYPES)[number];
export const LOGGABLE_ACTIVITY_TYPES = ["NOTE", "CALL", "MEETING", "WHATSAPP", "EMAIL"] as const;
export const SCHOOL_ACTIVITY_LABEL: Record<SchoolActivityTypeValue, string> = {
  NOTE: "Note",
  CALL: "Call",
  MEETING: "Meeting",
  WHATSAPP: "WhatsApp",
  EMAIL: "Email",
  STAGE_CHANGE: "Stage",
  DEMO: "Demo",
  CONTRACT: "Contract",
};

export const DEMO_STATUSES = ["SCHEDULED", "DONE", "CANCELLED", "NO_SHOW"] as const;
export type DemoStatusValue = (typeof DEMO_STATUSES)[number];
export const DEMO_STATUS_LABEL: Record<DemoStatusValue, string> = { SCHEDULED: "Scheduled", DONE: "Done", CANCELLED: "Cancelled", NO_SHOW: "No-show" };
export const DEMO_STATUS_TONE: Record<DemoStatusValue, BadgeVariant> = { SCHEDULED: "info", DONE: "success", CANCELLED: "outline", NO_SHOW: "destructive" };
export const DEMO_OUTCOMES = ["INTERESTED", "NEEDS_FOLLOW_UP", "NOT_INTERESTED"] as const;
export type DemoOutcomeValue = (typeof DEMO_OUTCOMES)[number];
export const DEMO_OUTCOME_LABEL: Record<DemoOutcomeValue, string> = {
  INTERESTED: "Interested",
  NEEDS_FOLLOW_UP: "Needs follow-up",
  NOT_INTERESTED: "Not interested",
};

export const CONTRACT_STATUSES = ["DRAFT", "SENT", "ACTIVE", "COMPLETED", "TERMINATED", "CANCELLED"] as const;
export type ContractStatusValue = (typeof CONTRACT_STATUSES)[number];
export const CONTRACT_STATUS_LABEL: Record<ContractStatusValue, string> = {
  DRAFT: "Draft",
  SENT: "Sent to school",
  ACTIVE: "Active",
  COMPLETED: "Completed",
  TERMINATED: "Terminated",
  CANCELLED: "Cancelled",
};
export const CONTRACT_STATUS_TONE: Record<ContractStatusValue, BadgeVariant> = {
  DRAFT: "outline",
  SENT: "info",
  ACTIVE: "success",
  COMPLETED: "outline",
  TERMINATED: "destructive",
  CANCELLED: "outline",
};

export const PRICING_MODELS = ["PER_STUDENT_MONTHLY", "FLAT_PER_TERM"] as const;
export type PricingModelValue = (typeof PRICING_MODELS)[number];
export const PRICING_MODEL_LABEL: Record<PricingModelValue, string> = {
  PER_STUDENT_MONTHLY: "Per student per month",
  FLAT_PER_TERM: "Flat fee per term",
};

export const SCHOOL_INVOICE_STATUSES = ["OPEN", "PARTIALLY_PAID", "PAID", "VOID"] as const;
export type SchoolInvoiceStatusValue = (typeof SCHOOL_INVOICE_STATUSES)[number];
export const SCHOOL_INVOICE_STATUS_LABEL: Record<SchoolInvoiceStatusValue, string> = {
  OPEN: "Open",
  PARTIALLY_PAID: "Partially paid",
  PAID: "Paid",
  VOID: "Void",
};
export const SCHOOL_INVOICE_STATUS_TONE: Record<SchoolInvoiceStatusValue, BadgeVariant> = {
  OPEN: "warning",
  PARTIALLY_PAID: "info",
  PAID: "success",
  VOID: "outline",
};

export const DAY_LABEL = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"] as const;
