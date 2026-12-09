import { BILL_STATUS_LABEL, type BillStatusValue } from "@/lib/constants/finance";
import { Badge, type BadgeVariant } from "@/components/ui/badge";

const TONE: Record<BillStatusValue, BadgeVariant> = { DRAFT: "outline", OPEN: "warning", PARTIALLY_PAID: "info", PAID: "success", VOID: "outline" };

export function BillStatusBadge({ status }: { status: BillStatusValue }) {
  return <Badge variant={TONE[status]}>{BILL_STATUS_LABEL[status]}</Badge>;
}
