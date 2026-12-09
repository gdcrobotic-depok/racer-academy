"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Check, Link2, Loader2, Unlink, Wand2 } from "lucide-react";
import { toast } from "sonner";
import {
  autoMatchAction,
  bankAdjustmentAction,
  deleteBankStatementAction,
  matchStatementLineAction,
  setStatementReconciledAction,
  unmatchStatementLineAction,
} from "@/lib/actions/finance-ops.actions";
import type { ActionResult } from "@/lib/utils/action-result";
import { formatIDR } from "@/lib/utils/money";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";

type Line = {
  id: string;
  date: string;
  description: string;
  reference: string | null;
  amount: number;
  matched: { entryId: string; number: string; description: string } | null;
};
type Ledger = { id: string; date: string; amount: number; entryId: string; number: string; description: string; memo: string | null };

function useRun() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const run = <T,>(fn: () => Promise<ActionResult<T>>, ok?: (data: T) => string | void) =>
    startTransition(async () => {
      const result = await fn();
      if (!result.ok) {
        toast.error(result.error.message);
        return;
      }
      const msg = ok?.(result.data);
      if (msg) toast.success(msg);
      router.refresh();
    });
  return { pending, run };
}

export function StatementToolbar({ statementId, reconciled, balanced }: { statementId: string; reconciled: boolean; balanced: boolean }) {
  const router = useRouter();
  const { pending, run } = useRun();
  return (
    <div className="flex flex-wrap gap-2">
      {reconciled ? (
        <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => setStatementReconciledAction({ statementId, reconciled: false }), () => "Statement reopened")}>
          Reopen
        </Button>
      ) : (
        <>
          <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => autoMatchAction({ statementId }), (d) => `${d.matched} line(s) matched`)}>
            {pending ? <Loader2 className="animate-spin" /> : <Wand2 />} Auto-match
          </Button>
          <Button size="sm" disabled={pending || !balanced} onClick={() => run(() => setStatementReconciledAction({ statementId, reconciled: true }), () => "Marked as reconciled")}>
            <Check /> Mark reconciled
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={pending}
            onClick={() => {
              if (!window.confirm("Delete this imported statement and all its matches? Posted adjustments block deletion.")) return;
              run(
                () => deleteBankStatementAction({ statementId }),
                () => {
                  router.push("/finance/cash/reconciliation");
                  return "Statement deleted";
                },
              );
            }}
          >
            Delete
          </Button>
        </>
      )}
    </div>
  );
}

export function StatementLineRow({
  line,
  ledger,
  counterAccounts,
  locked,
}: {
  line: Line;
  ledger: Ledger[];
  counterAccounts: { id: string; label: string }[];
  locked: boolean;
}) {
  const { pending, run } = useRun();
  const candidates = ledger.filter((g) => g.amount === line.amount);
  const [choice, setChoice] = useState(candidates[0]?.id ?? "");
  const [adjusting, setAdjusting] = useState(false);
  const [counter, setCounter] = useState("");
  const [memo, setMemo] = useState("");

  return (
    <tr className="border-t align-top">
      <td className="px-3 py-2 whitespace-nowrap">{line.date}</td>
      <td className="px-3 py-2">
        {line.description}
        {line.reference ? <span className="block text-xs text-muted-foreground">{line.reference}</span> : null}
      </td>
      <td className={`px-3 py-2 text-right tabular-nums ${line.amount < 0 ? "text-destructive" : ""}`}>{formatIDR(line.amount)}</td>
      <td className="px-3 py-2">
        {line.matched ? (
          <div className="flex items-start gap-2">
            <Link href={`/finance/journals/${line.matched.entryId}`} className="text-sm hover:underline">
              <span className="font-mono text-xs">{line.matched.number}</span> {line.matched.description}
            </Link>
            {locked ? null : (
              <Button size="sm" variant="ghost" disabled={pending} onClick={() => run(() => unmatchStatementLineAction({ statementLineId: line.id }))} aria-label="Unmatch">
                <Unlink />
              </Button>
            )}
          </div>
        ) : locked ? (
          <span className="text-sm text-muted-foreground">Unmatched</span>
        ) : (
          <div className="grid gap-2">
            {candidates.length ? (
              <div className="flex gap-2">
                <NativeSelect value={choice} onChange={(e) => setChoice(e.target.value)} className="min-w-0 flex-1">
                  {candidates.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.date} · {g.number} · {g.description.slice(0, 60)}
                    </option>
                  ))}
                </NativeSelect>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={pending || !choice}
                  onClick={() => run(() => matchStatementLineAction({ statementLineId: line.id, journalLineId: choice }), () => "Matched")}
                >
                  {pending ? <Loader2 className="animate-spin" /> : <Link2 />} Match
                </Button>
              </div>
            ) : (
              <span className="text-xs text-muted-foreground">No ledger line with this amount within ±7 days.</span>
            )}
            {adjusting ? (
              <div className="grid gap-2 rounded-md border p-2">
                <NativeSelect value={counter} onChange={(e) => setCounter(e.target.value)}>
                  <option value="">Book against…</option>
                  {counterAccounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.label}
                    </option>
                  ))}
                </NativeSelect>
                <Input value={memo} onChange={(e) => setMemo(e.target.value)} placeholder="Memo (optional), e.g. Biaya admin bulanan" />
                <div className="flex justify-end gap-2">
                  <Button size="sm" variant="ghost" onClick={() => setAdjusting(false)}>
                    Cancel
                  </Button>
                  <Button
                    size="sm"
                    disabled={pending || !counter}
                    onClick={() => run(() => bankAdjustmentAction({ statementLineId: line.id, counterAccountId: counter, memo }), (d) => `Posted ${d.number}`)}
                  >
                    Post adjustment
                  </Button>
                </div>
              </div>
            ) : (
              <button type="button" className="w-fit text-xs text-primary hover:underline" onClick={() => setAdjusting(true)}>
                Book as bank fee / interest / correction…
              </button>
            )}
          </div>
        )}
      </td>
    </tr>
  );
}
