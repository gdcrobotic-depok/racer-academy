"use client";

import { useState } from "react";
import { Ban, Loader2, Plus, ReceiptText, Trash2 } from "lucide-react";
import {
  createSchoolInvoiceAction,
  generateAllSchoolInvoicesAction,
  recordSchoolPaymentAction,
  voidSchoolInvoiceAction,
  voidSchoolPaymentAction,
} from "@/lib/actions/schools.actions";
import { formatIDR } from "@/lib/utils/money";
import { Button } from "@/components/ui/button";
import { Field, fieldA11y } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { rupiah, str, useRunner } from "./use-runner";

type Option = { id: string; label: string };

export function GenerateAllButton() {
  const { pending, run } = useRunner();
  return (
    <Button
      size="sm"
      disabled={pending}
      onClick={() =>
        run(() => generateAllSchoolInvoicesAction(), {
          success: (d) => (d.created ? `${d.created} invoice(s) issued across ${d.contracts} contract(s)` : "Nothing due right now") + (d.failed ? ` · ${d.failed} failed` : ""),
        })
      }
    >
      {pending ? <Loader2 className="animate-spin" /> : <ReceiptText />} Bill all due periods
    </Button>
  );
}

export function SchoolPaymentForm({ invoiceId, outstanding, accounts, today }: { invoiceId: string; outstanding: number; accounts: Option[]; today: string }) {
  const { pending, errors, run } = useRunner();
  const [amount, setAmount] = useState(String(outstanding));
  const [pph, setPph] = useState("");
  const settled = (Number(amount.replace(/\D/g, "")) || 0) + (Number(pph.replace(/\D/g, "")) || 0);
  return (
    <form
      noValidate
      className="grid gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        run(
          () =>
            recordSchoolPaymentAction({
              invoiceId,
              paymentDate: str(fd, "paymentDate"),
              amount: rupiah(fd, "amount"),
              withholdingAmount: rupiah(fd, "withholdingAmount"),
              depositAccountId: str(fd, "depositAccountId"),
              reference: str(fd, "reference"),
              notes: str(fd, "notes"),
            }),
          { success: (d) => `Payment ${d.number} recorded` },
        );
      }}
    >
      <div className="grid grid-cols-2 gap-3">
        <Field label="Received on" htmlFor="sp-date" error={errors.paymentDate}>
          <Input type="date" name="paymentDate" defaultValue={today} {...fieldA11y("sp-date", errors.paymentDate)} />
        </Field>
        <Field label="Into account" htmlFor="sp-acc" error={errors.depositAccountId}>
          <NativeSelect name="depositAccountId" defaultValue={accounts[0]?.id ?? ""} {...fieldA11y("sp-acc", errors.depositAccountId)}>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.label}
              </option>
            ))}
          </NativeSelect>
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Amount received (Rp)" htmlFor="sp-amount" error={errors.amount}>
          <Input name="amount" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} {...fieldA11y("sp-amount", errors.amount)} />
        </Field>
        <Field label="PPh 23 withheld (Rp)" htmlFor="sp-pph" hint="If the school deducted tax">
          <Input name="withholdingAmount" inputMode="numeric" value={pph} onChange={(e) => setPph(e.target.value)} placeholder="0" {...fieldA11y("sp-pph")} />
        </Field>
      </div>
      <Field label="Reference" htmlFor="sp-ref">
        <Input name="reference" placeholder="Transfer BCA 28/11, bukti potong no." {...fieldA11y("sp-ref")} />
      </Field>
      <p className={`text-xs ${settled > outstanding ? "text-destructive" : "text-muted-foreground"}`}>
        Settles {formatIDR(settled)} of {formatIDR(outstanding)} outstanding.
      </p>
      <div className="flex justify-end">
        <Button type="submit" disabled={pending || accounts.length === 0}>
          {pending ? <Loader2 className="animate-spin" /> : null} Record payment
        </Button>
      </div>
    </form>
  );
}

export function VoidSchoolDocButton({ kind, id, label }: { kind: "invoice" | "payment"; id: string; label: string }) {
  const { pending, run } = useRunner();
  return (
    <Button
      size="sm"
      variant="ghost"
      disabled={pending}
      onClick={() => {
        const reason = window.prompt(`Void ${label}? Its journal entry will be reversed.\n\nReason:`)?.trim();
        if (!reason || reason.length < 3) return;
        run(() => (kind === "invoice" ? voidSchoolInvoiceAction({ id, reason }) : voidSchoolPaymentAction({ id, reason })), { success: `${label} voided` });
      }}
    >
      {pending ? <Loader2 className="animate-spin" /> : <Ban />} Void
    </Button>
  );
}

type Line = { description: string; quantity: string; unitPrice: string };

export function ManualSchoolInvoiceForm({ schools, contracts, today }: { schools: Option[]; contracts: (Option & { schoolId: string })[]; today: string }) {
  const { pending, errors, run, router } = useRunner();
  const onDone = (id: string) => router.push(`/schools/billing/${id}`);
  const [schoolId, setSchoolId] = useState("");
  const [lines, setLines] = useState<Line[]>([{ description: "", quantity: "1", unitPrice: "" }]);
  const total = lines.reduce((s, l) => s + (Number(l.quantity) || 0) * (Number(l.unitPrice.replace(/\D/g, "")) || 0), 0);
  return (
    <form
      noValidate
      className="grid gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        run(
          () =>
            createSchoolInvoiceAction({
              schoolId,
              contractId: str(fd, "contractId"),
              issueDate: str(fd, "issueDate"),
              dueDate: str(fd, "dueDate"),
              description: str(fd, "description"),
              taxPercent: Number(str(fd, "taxPercent") || 0),
              notes: str(fd, "notes"),
              lines: lines.map((l) => ({ description: l.description, quantity: Number(l.quantity) || 1, unitPrice: Number(l.unitPrice.replace(/\D/g, "")) || 0 })),
            }),
          { success: (d) => `Invoice ${d.number} issued`, onOk: (d) => onDone(d.id), refresh: false },
        );
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="School" htmlFor="mi-school" error={errors.schoolId}>
          <NativeSelect value={schoolId} onChange={(e) => setSchoolId(e.target.value)} {...fieldA11y("mi-school", errors.schoolId)}>
            <option value="">Choose…</option>
            {schools.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label="Contract" htmlFor="mi-contract">
          <NativeSelect name="contractId" defaultValue="" key={schoolId} {...fieldA11y("mi-contract")}>
            <option value="">—</option>
            {contracts
              .filter((c) => c.schoolId === schoolId)
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
          </NativeSelect>
        </Field>
        <Field label="Issue date" htmlFor="mi-issue">
          <Input type="date" name="issueDate" defaultValue={today} {...fieldA11y("mi-issue")} />
        </Field>
        <Field label="Due date" htmlFor="mi-due" error={errors.dueDate}>
          <Input type="date" name="dueDate" defaultValue={today} {...fieldA11y("mi-due", errors.dueDate)} />
        </Field>
      </div>
      <Field label="Description" htmlFor="mi-desc" error={errors.description}>
        <Input name="description" placeholder="Robotics competition fee, kit purchase…" {...fieldA11y("mi-desc", errors.description)} />
      </Field>
      <div className="grid gap-2">
        {lines.map((l, i) => (
          <div key={i} className="grid grid-cols-[1fr_5rem_9rem_auto] gap-2">
            <Input value={l.description} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, description: e.target.value } : x)))} placeholder="Item" aria-label="Item" />
            <Input value={l.quantity} inputMode="numeric" onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, quantity: e.target.value } : x)))} aria-label="Qty" />
            <Input value={l.unitPrice} inputMode="numeric" onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, unitPrice: e.target.value } : x)))} placeholder="Unit price" aria-label="Unit price" />
            <Button type="button" size="sm" variant="ghost" aria-label="Remove line" disabled={lines.length === 1} onClick={() => setLines(lines.filter((_, j) => j !== i))}>
              <Trash2 />
            </Button>
          </div>
        ))}
        <Button type="button" size="sm" variant="outline" className="w-fit" onClick={() => setLines([...lines, { description: "", quantity: "1", unitPrice: "" }])}>
          <Plus /> Add line
        </Button>
      </div>
      <div className="grid grid-cols-[8rem_1fr] items-end gap-3">
        <Field label="PPN %" htmlFor="mi-tax">
          <Input name="taxPercent" inputMode="decimal" defaultValue="0" {...fieldA11y("mi-tax")} />
        </Field>
        <p className="pb-2 text-right text-sm">
          Subtotal <b className="tabular-nums">{formatIDR(total)}</b>
        </p>
      </div>
      <div className="flex justify-end">
        <Button type="submit" disabled={pending || !schoolId}>
          {pending ? <Loader2 className="animate-spin" /> : null} Issue invoice
        </Button>
      </div>
    </form>
  );
}
