import { LEAD_STATUS_LABEL, TRIAL_BOOKING_STATUS_LABEL, type LeadStatusValue } from "@/lib/constants/crm";
import { Badge, type BadgeVariant } from "@/components/ui/badge";

const LEAD_TONE: Record<LeadStatusValue, BadgeVariant> = {
  NEW: "info",
  TRIAL_BOOKED: "warning",
  ATTENDED: "secondary",
  CONVERTED: "success",
  DROPPED: "outline",
};

const BOOKING_TONE: Record<string, BadgeVariant> = {
  BOOKED: "warning",
  CONFIRMED: "warning",
  ATTENDED: "success",
  NO_SHOW: "destructive",
  CANCELLED: "outline",
  RESCHEDULED: "outline",
};

export function LeadStatusBadge({ status }: { status: LeadStatusValue }) {
  return <Badge variant={LEAD_TONE[status]}>{LEAD_STATUS_LABEL[status]}</Badge>;
}

export function TrialBookingStatusBadge({ status }: { status: string }) {
  return <Badge variant={BOOKING_TONE[status] ?? "outline"}>{TRIAL_BOOKING_STATUS_LABEL[status] ?? status}</Badge>;
}
