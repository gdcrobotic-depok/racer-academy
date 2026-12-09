"use client";

import { useState, useTransition } from "react";
import { Ban, Banknote, Copy, Loader2, Send } from "lucide-react";
import { toast } from "sonner";
import { issueInvoiceAction, recordManualPaymentAction, voidInvoiceAction } from "@/lib/actions/billing.actions";
import { PAYABLE_INVOICE_STATUSES, type InvoiceStatusValue } from "@/lib/constants/billing";
import type { ActionResult } from "@/lib/utils/action-result";
import { formatIDR } from "@/lib/utils/money";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";

interface Props {
  invoiceId: string;
  status: InvoiceStatusValue;
  balance: number;
  payUrl: string;
  today: string;
}

export function InvoiceActions({ invoiceId, status, balance, payUrl, today }: Props) {
  const [pending, startTransition] = useTransition();
  const [amount, setAmount] = useState(String(balance));
  const [method, setMethod] = useState<"CASH" | "BANK_TRANSFER">("BANK_TRANSFER");
  const [paidOn, setPaidOn] = useState(today);
  const [reference, setReference] = useState("");
  const [voidReason, setVoidReason] = useState("");
  const payable = PAYABLE_INVOICE_STATUSES.includes(status);

  const run = <T,>(fn: () => Promise<ActionResult<T>>, success: (data: T) => string) =>
    startTransition(async () => {
      const result = await fn();
      if (!result.ok) {
        toast.error(Object.values(result.error.fieldErrors ?? {}).find((m) => m?.[0])?.[0] ?? result.error.message);
        return;
      }
      toast.success(success(result.data));
    });

  return (
    <>
      {status === "DRAFT" ? (
        <Button size="lg" disabled={pending} onClick={() => run(() => issueInvoiceAction({ invoiceId }), (d) => `Issued ${d.number} — parent notified`)}>
          {pending ? <Loader2 className="animate-spin" /> : <Send />} Issue &amp; send invoice
        </Button>
      ) : null}

      {payable ? (
        <Card>
          <CardHeader>
            <CardTitle>Payment link</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-2">
            <Input readOnly value={payUrl} aria-label="Payment link" onFocus={(e) => e.currentTarget.select()} />
            <Button
              variant="outline"
              size="sm"
              className="justify-self-start"
              onClick={() => navigator.clipboard.writeText(payUrl).then(() => toast.success("Link copied"))}
            >
              <Copy /> Copy link
            </Button>
          </CardContent>
        </Card>
      ) : null}

      {payable ? (
        <Card>
          <CardHeader>
            <CardTitle>Record payment received</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Amount (IDR)" htmlFor="amount" hint={`Balance ${formatIDR(balance)}`}>
                <Input id="amount" type="number" min={1} max={balance} value={amount} onChange={(e) => setAmount(e.target.value)} />
              </Field>
              <Field label="Received on" htmlFor="paidOn">
                <Input id="paidOn" type="date" max={today} value={paidOn} onChange={(e) => setPaidOn(e.target.value)} />
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Method" htmlFor="method">
                <NativeSelect id="method" value={method} onChange={(e) => setMethod(e.target.value as typeof method)}>
                  <option value="BANK_TRANSFER">Bank transfer</option>
                  <option value="CASH">Cash</option>
                </NativeSelect>
              </Field>
              <Field label="Reference" htmlFor="reference">
                <Input id="reference" placeholder="Transfer ref / receipt no." value={reference} onChange={(e) => setReference(e.target.value)} />
              </Field>
            </div>
            <Button
              disabled={pending || !amount}
              onClick={() =>
                run(
                  () => recordManualPaymentAction({ invoiceId, amount: Number(amount), method, paidOn, reference }),
                  (d) => (d.status === "PAID" ? "Payment recorded — invoice paid" : "Partial payment recorded"),
                )
              }
            >
              {pending ? <Loader2 className="animate-spin" /> : <Banknote />} Record payment
            </Button>
          </CardContent>
        </Card>
      ) : null}

      {status !== "VOID" && status !== "PAID" ? (
        <Card>
          <CardHeader>
            <CardTitle>Void invoice</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-2">
            <Input placeholder="Reason" value={voidReason} onChange={(e) => setVoidReason(e.target.value)} aria-label="Void reason" />
            <Button
              variant="destructive"
              size="sm"
              className="justify-self-start"
              disabled={pending || voidReason.trim().length < 3}
              onClick={() => run(() => voidInvoiceAction({ invoiceId, reason: voidReason }), () => "Invoice voided — reminders cancelled")}
            >
              <Ban /> Void
            </Button>
          </CardContent>
        </Card>
      ) : null}
    </>
  );
}
