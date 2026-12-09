"use client";

import { useState, useTransition } from "react";
import { Loader2, RotateCcw, UserX } from "lucide-react";
import { toast } from "sonner";
import { changeLeadStatusAction } from "@/lib/actions/lead.actions";
import type { LeadStatusValue } from "@/lib/constants/crm";
import { isManualTransition } from "@/lib/services/crm/lead-state";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

/** Manual pipeline moves: drop (with reason) and reopen. Other moves come from real events. */
export function LeadStatusControl({ leadId, status }: { leadId: string; status: LeadStatusValue }) {
  const [dropping, setDropping] = useState(false);
  const [reason, setReason] = useState("");
  const [pending, startTransition] = useTransition();

  const submit = (toStatus: LeadStatusValue, why?: string) =>
    startTransition(async () => {
      const result = await changeLeadStatusAction({ leadId, toStatus, reason: why });
      if (!result.ok) {
        toast.error(result.error.fieldErrors?.reason?.[0] ?? result.error.message);
        return;
      }
      toast.success(toStatus === "DROPPED" ? "Lead dropped" : "Lead reopened");
      setDropping(false);
      setReason("");
    });

  if (isManualTransition(status, "NEW")) {
    return (
      <Button variant="outline" size="sm" disabled={pending} onClick={() => submit("NEW")}>
        {pending ? <Loader2 className="animate-spin" /> : <RotateCcw />} Reopen
      </Button>
    );
  }

  if (!isManualTransition(status, "DROPPED")) return null;

  if (!dropping) {
    return (
      <Button variant="outline" size="sm" onClick={() => setDropping(true)}>
        <UserX /> Drop lead
      </Button>
    );
  }

  return (
    <div className="grid w-full gap-2 rounded-lg border bg-background p-3 sm:w-80">
      <label htmlFor="drop-reason" className="text-sm font-medium">
        Why is this lead dropped?
      </label>
      <Textarea
        id="drop-reason"
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        placeholder="e.g. Chose another course, schedule doesn't fit"
        rows={3}
        autoFocus
      />
      <div className="flex justify-end gap-2">
        <Button variant="ghost" size="sm" onClick={() => setDropping(false)}>
          Cancel
        </Button>
        <Button variant="destructive" size="sm" disabled={pending} onClick={() => submit("DROPPED", reason)}>
          {pending ? <Loader2 className="animate-spin" /> : null} Drop
        </Button>
      </div>
    </div>
  );
}
