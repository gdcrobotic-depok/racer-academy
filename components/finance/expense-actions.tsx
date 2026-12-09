"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { changeExpenseStatusAction } from "@/lib/actions/finance.actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";

export function ExpenseActions({
  expenseId,
  status,
  cashAccounts,
  today,
}: {
  expenseId: string;
  status: string;
  cashAccounts: { id: string; label: string }[];
  today: string;
}) {
  const [paying, setPaying] = useState(false);
  const [paymentAccountId, setAccount] = useState(cashAccounts[0]?.id ?? "");
  const [paidOn, setPaidOn] = useState(today);
  const [pending, startTransition] = useTransition();

  const act = (action: "approve" | "pay" | "void") =>
    startTransition(async () => {
      if (action === "void" && !window.confirm("Void this expense? Any posted journal entries are reversed.")) return;
      const result = await changeExpenseStatusAction({ expenseId, action, paymentAccountId, paidOn });
      if (!result.ok) toast.error(result.error.message);
      else {
        toast.success(action === "pay" ? "Marked paid" : action === "approve" ? "Approved" : "Voided");
        setPaying(false);
      }
    });

  if (paying) {
    return (
      <div className="grid w-56 gap-1.5">
        <NativeSelect value={paymentAccountId} onChange={(e) => setAccount(e.target.value)} aria-label="Paid from" className="h-8 text-xs">
          {cashAccounts.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </NativeSelect>
        <Input type="date" value={paidOn} onChange={(e) => setPaidOn(e.target.value)} aria-label="Paid on" className="h-8 text-xs" />
        <div className="flex gap-1">
          <Button size="sm" disabled={pending} onClick={() => act("pay")}>
            Confirm
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setPaying(false)}>
            Cancel
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex gap-1">
      {status === "DRAFT" ? (
        <Button size="sm" variant="ghost" disabled={pending} onClick={() => act("approve")}>
          Approve
        </Button>
      ) : null}
      {status === "APPROVED" ? (
        <Button size="sm" variant="ghost" disabled={pending} onClick={() => setPaying(true)}>
          Mark paid
        </Button>
      ) : null}
      {status !== "VOID" ? (
        <Button size="sm" variant="ghost" disabled={pending} onClick={() => act("void")}>
          Void
        </Button>
      ) : null}
    </div>
  );
}
