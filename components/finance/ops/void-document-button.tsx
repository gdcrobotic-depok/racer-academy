"use client";

import { useTransition } from "react";
import { Ban, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { voidArAdjustmentAction, voidBillPaymentAction, voidCashTransferAction } from "@/lib/actions/finance-ops.actions";
import { Button } from "@/components/ui/button";

const ACTIONS = {
  billPayment: voidBillPaymentAction,
  arAdjustment: voidArAdjustmentAction,
  cashTransfer: voidCashTransferAction,
} as const;

/** Voids a posted document (reversal journal dated `today`) after asking for a reason. */
export function VoidDocumentButton({ kind, id, label, today }: { kind: keyof typeof ACTIONS; id: string; label: string; today: string }) {
  const [pending, startTransition] = useTransition();
  return (
    <Button
      size="sm"
      variant="ghost"
      disabled={pending}
      onClick={() => {
        const reason = window.prompt(`Void ${label}? Its journal entry will be reversed today.\n\nReason:`);
        if (!reason || reason.trim().length < 3) return;
        startTransition(async () => {
          const result = await ACTIONS[kind]({ id, reason: reason.trim(), voidOn: today });
          if (!result.ok) toast.error(result.error.message);
          else toast.success(`${label} voided`);
        });
      }}
    >
      {pending ? <Loader2 className="animate-spin" /> : <Ban />} Void
    </Button>
  );
}
