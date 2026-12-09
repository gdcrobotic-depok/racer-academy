import { INVOICE_STATUS_LABEL, INVOICE_STATUS_LABEL_ID, type InvoiceStatusValue } from "@/lib/constants/billing";
import { Badge, type BadgeVariant } from "@/components/ui/badge";

const TONE: Record<InvoiceStatusValue, BadgeVariant> = {
  DRAFT: "outline",
  PENDING: "info",
  PARTIALLY_PAID: "warning",
  PAID: "success",
  OVERDUE: "destructive",
  VOID: "secondary",
};

export function InvoiceStatusBadge({ status, locale = "en" }: { status: InvoiceStatusValue; locale?: "en" | "id" }) {
  return <Badge variant={TONE[status]}>{(locale === "id" ? INVOICE_STATUS_LABEL_ID : INVOICE_STATUS_LABEL)[status]}</Badge>;
}
