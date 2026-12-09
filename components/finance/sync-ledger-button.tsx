"use client";

import { useTransition } from "react";
import { Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { syncLedgerAction } from "@/lib/actions/finance.actions";
import { Button } from "@/components/ui/button";

export function SyncLedgerButton({ pending }: { pending: number }) {
  const [busy, startTransition] = useTransition();
  return (
    <Button
      variant={pending > 0 ? "default" : "outline"}
      size="sm"
      disabled={busy}
      onClick={() =>
        startTransition(async () => {
          const result = await syncLedgerAction();
          if (!result.ok) {
            toast.error(result.error.message);
            return;
          }
          const r = result.data;
          const posted = r.invoices + r.payments + r.refunds + r.voids + r.expenses + r.schools + r.recognised;
          if (r.failed.length) toast.warning(`Posted ${posted}; ${r.failed.length} failed — check the server log.`);
          else toast.success(posted ? `Posted ${posted} entr${posted === 1 ? "y" : "ies"}` : "Ledger is up to date");
        })
      }
    >
      {busy ? <Loader2 className="animate-spin" /> : <RefreshCw />} {pending > 0 ? `Post ${pending} pending` : "Post now"}
    </Button>
  );
}
