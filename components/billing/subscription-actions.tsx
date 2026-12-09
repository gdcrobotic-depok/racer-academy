"use client";

import { useTransition } from "react";
import { toast } from "sonner";
import { changeSubscriptionStatusAction } from "@/lib/actions/billing.actions";
import { Button } from "@/components/ui/button";

export function SubscriptionActions({ subscriptionId, status }: { subscriptionId: string; status: string }) {
  const [pending, startTransition] = useTransition();
  const act = (action: "pause" | "resume" | "cancel") =>
    startTransition(async () => {
      if (action === "cancel" && !window.confirm("Stop billing this enrolment? Open invoices are not affected.")) return;
      const result = await changeSubscriptionStatusAction({ subscriptionId, action });
      if (!result.ok) toast.error(result.error.message);
      else toast.success(action === "pause" ? "Paused" : action === "resume" ? "Resumed" : "Cancelled");
    });

  return (
    <div className="flex gap-1">
      {status === "ACTIVE" ? (
        <Button size="sm" variant="ghost" disabled={pending} onClick={() => act("pause")}>
          Pause
        </Button>
      ) : null}
      {status === "PAUSED" ? (
        <Button size="sm" variant="ghost" disabled={pending} onClick={() => act("resume")}>
          Resume
        </Button>
      ) : null}
      {status === "ACTIVE" || status === "PAUSED" ? (
        <Button size="sm" variant="ghost" disabled={pending} onClick={() => act("cancel")}>
          Cancel
        </Button>
      ) : null}
    </div>
  );
}
