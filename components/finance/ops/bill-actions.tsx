"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { Ban, CheckCircle2, Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { billActionAction } from "@/lib/actions/finance-ops.actions";
import type { BillStatusValue } from "@/lib/constants/finance";
import { Button } from "@/components/ui/button";

export function BillActions({ billId, number, status, paid }: { billId: string; number: string; status: BillStatusValue; paid: number }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const run = (action: "approve" | "void" | "delete", reason?: string) =>
    startTransition(async () => {
      const result = await billActionAction({ billId, action, reason });
      if (!result.ok) {
        toast.error(result.error.message);
        return;
      }
      toast.success(action === "approve" ? `${number} approved` : action === "delete" ? "Draft deleted" : `${number} voided`);
      if (action === "delete") router.push("/finance/ap/bills");
    });

  return (
    <div className="flex flex-wrap gap-2">
      {status === "DRAFT" ? (
        <>
          <Button size="sm" disabled={pending} onClick={() => run("approve")}>
            {pending ? <Loader2 className="animate-spin" /> : <CheckCircle2 />} Approve & post
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={pending}
            onClick={() => {
              if (window.confirm(`Delete draft ${number}?`)) run("delete");
            }}
          >
            <Trash2 /> Delete draft
          </Button>
        </>
      ) : null}
      {status === "OPEN" && paid === 0 ? (
        <Button
          size="sm"
          variant="ghost"
          disabled={pending}
          onClick={() => {
            const reason = window.prompt(`Void ${number}? The A/P posting is reversed today.\n\nReason:`);
            if (reason && reason.trim().length >= 3) run("void", reason.trim());
          }}
        >
          <Ban /> Void bill
        </Button>
      ) : null}
    </div>
  );
}
