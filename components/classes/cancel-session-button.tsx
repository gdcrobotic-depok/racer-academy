"use client";

import { useState, useTransition } from "react";
import { Loader2, XCircle } from "lucide-react";
import { toast } from "sonner";
import { cancelSessionAction } from "@/lib/actions/batch.actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function CancelSessionButton({ sessionId }: { sessionId: string }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [pending, startTransition] = useTransition();

  if (!open) {
    return (
      <Button variant="ghost" size="icon" aria-label="Cancel session" onClick={() => setOpen(true)}>
        <XCircle />
      </Button>
    );
  }

  return (
    <div className="flex items-center gap-1">
      <Input
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        placeholder="Reason (e.g. public holiday)"
        className="h-8 w-48"
        aria-label="Cancellation reason"
        autoFocus
      />
      <Button
        size="sm"
        variant="destructive"
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            const result = await cancelSessionAction({ sessionId, reason });
            if (!result.ok) toast.error(result.error.fieldErrors?.reason?.[0] ?? result.error.message);
            else setOpen(false);
          })
        }
      >
        {pending ? <Loader2 className="animate-spin" /> : null} Cancel
      </Button>
      <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>
        Keep
      </Button>
    </div>
  );
}
