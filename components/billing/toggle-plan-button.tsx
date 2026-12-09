"use client";

import { useTransition } from "react";
import { toast } from "sonner";
import { togglePlanAction } from "@/lib/actions/billing.actions";
import { Button } from "@/components/ui/button";

export function TogglePlanButton({ planId, isActive }: { planId: string; isActive: boolean }) {
  const [pending, startTransition] = useTransition();
  return (
    <Button
      size="sm"
      variant="ghost"
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          const result = await togglePlanAction({ planId, isActive: !isActive });
          if (!result.ok) toast.error(result.error.message);
        })
      }
    >
      {isActive ? "Deactivate" : "Activate"}
    </Button>
  );
}
