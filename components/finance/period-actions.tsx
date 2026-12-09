"use client";

import { useTransition } from "react";
import { toast } from "sonner";
import { changePeriodStatusAction, ensureYearAction } from "@/lib/actions/finance.actions";
import { Button } from "@/components/ui/button";

type Action = "close" | "lock" | "reopen" | "unlock";

const CONFIRM: Record<Action, string> = {
  close: "Close this month? System postings for it will move to the current month.",
  lock: "Lock this month? Nothing can be posted to it until a super admin unlocks it.",
  reopen: "Reopen this month for postings?",
  unlock: "Unlock this month (back to closed)?",
};

export function PeriodActions({ periodId, status, isSuperAdmin }: { periodId: string; status: string; isSuperAdmin: boolean }) {
  const [pending, startTransition] = useTransition();
  const act = (action: Action) =>
    startTransition(async () => {
      if (!window.confirm(CONFIRM[action])) return;
      const result = await changePeriodStatusAction({ periodId, action });
      if (!result.ok) toast.error(result.error.message);
    });

  return (
    <div className="flex gap-1">
      {status === "OPEN" ? (
        <Button size="sm" variant="ghost" disabled={pending} onClick={() => act("close")}>
          Close
        </Button>
      ) : null}
      {status === "CLOSED" ? (
        <>
          <Button size="sm" variant="ghost" disabled={pending} onClick={() => act("reopen")}>
            Reopen
          </Button>
          <Button size="sm" variant="ghost" disabled={pending} onClick={() => act("lock")}>
            Lock
          </Button>
        </>
      ) : null}
      {status === "LOCKED" && isSuperAdmin ? (
        <Button size="sm" variant="ghost" disabled={pending} onClick={() => act("unlock")}>
          Unlock
        </Button>
      ) : null}
    </div>
  );
}

export function EnsureYearButton({ year }: { year: number }) {
  const [pending, startTransition] = useTransition();
  return (
    <Button
      size="sm"
      variant="outline"
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          const result = await ensureYearAction(year);
          if (!result.ok) toast.error(result.error.message);
        })
      }
    >
      Create all {year} periods
    </Button>
  );
}
