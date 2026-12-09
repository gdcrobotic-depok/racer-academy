"use client";

import { useTransition } from "react";
import { Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { cancelTrialSlotAction } from "@/lib/actions/trial.actions";
import { Button } from "@/components/ui/button";

export function CancelSlotButton({ slotId }: { slotId: string }) {
  const [pending, startTransition] = useTransition();

  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label="Close slot"
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          const result = await cancelTrialSlotAction({ slotId });
          if (!result.ok) toast.error(result.error.message);
        })
      }
    >
      {pending ? <Loader2 className="animate-spin" /> : <Trash2 />}
    </Button>
  );
}
