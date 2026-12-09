"use client";

import { useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { createArAdjustmentAction } from "@/lib/actions/finance-ops.actions";
import { AR_ADJUSTMENT_KIND_LABEL, type ArAdjustmentKindValue } from "@/lib/constants/finance";
import { formatIDR } from "@/lib/utils/money";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";

export interface InvoiceOption {
  id: string;
  label: string;
  outstanding: number;
  guardianId: string;
}

const HELP: Record<ArAdjustmentKindValue, string> = {
  CREDIT_NOTE: "Reduces the invoice (price correction, discount after issue). Posted as a discount: Dr discounts / Cr receivables.",
  WRITE_OFF: "The amount won't be collected. Posted as bad-debt expense: Dr bad debt / Cr receivables.",
  CREDIT_APPLICATION: "Uses the parent's overpayment to settle this invoice: Dr customer credit / Cr receivables.",
  CREDIT_REFUND: "Pays the overpayment back to the parent: Dr customer credit / Cr cash or bank.",
};

/**
 * Non-cash A/R adjustments. With `fixedKind` the kind selector is hidden (e.g. the credit
 * page). `credit` = the parent's unused overpayment (enables apply / refund).
 */
export function ArAdjustmentForm({
  invoices,
  credit,
  cashAccounts,
  today,
  fixedKind,
  onlyKinds,
}: {
  invoices: InvoiceOption[];
  credit: { guardianId: string; amount: number } | null;
  cashAccounts: { id: string; label: string }[];
  today: string;
  fixedKind?: ArAdjustmentKindValue;
  /** Restrict the selector (e.g. the credit page offers only apply / refund). */
  onlyKinds?: ArAdjustmentKindValue[];
}) {
  const kinds = (["CREDIT_NOTE", "WRITE_OFF", "CREDIT_APPLICATION", "CREDIT_REFUND"] as const).filter(
    (k) =>
      (!onlyKinds || onlyKinds.includes(k)) &&
      (k === "CREDIT_REFUND" ? Boolean(credit) : k === "CREDIT_APPLICATION" ? Boolean(credit) && invoices.length > 0 : invoices.length > 0),
  );
  const [kind, setKind] = useState<ArAdjustmentKindValue>(fixedKind ?? kinds[0] ?? "CREDIT_NOTE");
  const [invoiceId, setInvoiceId] = useState(invoices[0]?.id ?? "");
  const [cashAccountId, setCashAccountId] = useState(cashAccounts[0]?.id ?? "");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(today);
  const [reason, setReason] = useState("");
  const [pending, startTransition] = useTransition();

  const invoice = invoices.find((i) => i.id === invoiceId);
  const max = kind === "CREDIT_REFUND" ? (credit?.amount ?? 0) : kind === "CREDIT_APPLICATION" ? Math.min(credit?.amount ?? 0, invoice?.outstanding ?? 0) : (invoice?.outstanding ?? 0);

  if (kinds.length === 0 && !fixedKind) return <p className="text-sm text-muted-foreground">Nothing to adjust: no open invoices and no unused credit.</p>;

  const submit = () =>
    startTransition(async () => {
      const result = await createArAdjustmentAction({
        kind,
        invoiceId: kind === "CREDIT_REFUND" ? "" : invoiceId,
        guardianId: kind === "CREDIT_REFUND" ? credit?.guardianId : "",
        cashAccountId: kind === "CREDIT_REFUND" ? cashAccountId : "",
        adjustmentDate: date,
        amount: Number(amount),
        reason,
      });
      if (!result.ok) {
        const first = Object.values(result.error.fieldErrors ?? {}).find((m) => m?.[0])?.[0];
        toast.error(first ? `${result.error.message} — ${first}` : result.error.message);
        return;
      }
      toast.success(`${AR_ADJUSTMENT_KIND_LABEL[kind]} ${result.data.number} posted`);
      setAmount("");
      setReason("");
    });

  return (
    <div className="grid gap-3">
      {!fixedKind ? (
        <Field label="Type" htmlFor="adj-kind">
          <NativeSelect id="adj-kind" value={kind} onChange={(e) => setKind(e.target.value as ArAdjustmentKindValue)}>
            {kinds.map((k) => (
              <option key={k} value={k}>
                {AR_ADJUSTMENT_KIND_LABEL[k]}
              </option>
            ))}
          </NativeSelect>
        </Field>
      ) : null}
      <p className="text-xs text-muted-foreground">{HELP[kind]}</p>
      {kind === "CREDIT_REFUND" ? (
        <Field label="Paid from" htmlFor="adj-cash">
          <NativeSelect id="adj-cash" value={cashAccountId} onChange={(e) => setCashAccountId(e.target.value)}>
            {cashAccounts.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </NativeSelect>
        </Field>
      ) : (
        <Field label="Invoice" htmlFor="adj-invoice">
          <NativeSelect id="adj-invoice" value={invoiceId} onChange={(e) => setInvoiceId(e.target.value)}>
            {invoices.map((i) => (
              <option key={i.id} value={i.id}>
                {i.label}
              </option>
            ))}
          </NativeSelect>
        </Field>
      )}
      <div className="grid grid-cols-2 gap-3">
        <Field label="Amount (IDR)" htmlFor="adj-amount" hint={`Max ${formatIDR(max)}`}>
          <Input id="adj-amount" type="number" min={1} max={max} step={1000} value={amount} onChange={(e) => setAmount(e.target.value)} />
        </Field>
        <Field label="Date" htmlFor="adj-date">
          <Input id="adj-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
      </div>
      <Button type="button" variant="ghost" size="sm" className="justify-self-start" disabled={!max} onClick={() => setAmount(String(max))}>
        Use full amount ({formatIDR(max)})
      </Button>
      <Field label="Reason" htmlFor="adj-reason" hint="Shown on the customer card and in the journal">
        <Input id="adj-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. sibling discount agreed after issue" />
      </Field>
      <Button disabled={pending || !Number(amount) || Number(amount) > max || reason.trim().length < 3} onClick={submit}>
        {pending ? <Loader2 className="animate-spin" /> : null} Post {AR_ADJUSTMENT_KIND_LABEL[kind].toLowerCase()}
      </Button>
    </div>
  );
}
