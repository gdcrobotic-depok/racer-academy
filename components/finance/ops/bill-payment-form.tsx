"use client";

import { useMemo, useState, useTransition } from "react";
import { Loader2, Wand2 } from "lucide-react";
import { toast } from "sonner";
import { recordBillPaymentAction } from "@/lib/actions/finance-ops.actions";
import { allocateOldestFirst } from "@/lib/services/accounting/subledger-math";
import { formatIDR } from "@/lib/utils/money";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";

export interface OpenBill {
  id: string;
  number: string;
  vendorInvoiceNo: string | null;
  branchId: string;
  vendorId: string;
  dueDate: string;
  outstanding: number;
}

/** Pay one vendor: pick the branch + vendor, then split the amount over its open bills. */
export function BillPaymentForm({
  branches,
  vendors,
  openBills,
  cashAccounts,
  today,
}: {
  branches: { id: string; name: string }[];
  vendors: { id: string; name: string }[];
  openBills: OpenBill[];
  cashAccounts: { id: string; label: string }[];
  today: string;
}) {
  const [branchId, setBranchId] = useState(branches[0]?.id ?? "");
  const [vendorId, setVendorId] = useState("");
  const [date, setDate] = useState(today);
  const [accountId, setAccountId] = useState(cashAccounts[0]?.id ?? "");
  const [reference, setReference] = useState("");
  const [alloc, setAlloc] = useState<Record<string, string>>({});
  const [pending, startTransition] = useTransition();

  const bills = useMemo(() => openBills.filter((b) => b.branchId === branchId && b.vendorId === vendorId), [openBills, branchId, vendorId]);
  const vendorsWithBills = vendors.filter((v) => openBills.some((b) => b.vendorId === v.id && b.branchId === branchId));
  const total = bills.reduce((s, b) => s + (Number(alloc[b.id]) || 0), 0);
  const owed = bills.reduce((s, b) => s + b.outstanding, 0);

  const fillAll = () => setAlloc(Object.fromEntries(bills.map((b) => [b.id, String(b.outstanding)])));
  const spread = () => {
    const amount = Number(window.prompt("Amount to pay (IDR)? It is applied to the oldest bills first.", String(owed)));
    if (!amount) return;
    const { allocations } = allocateOldestFirst(amount, bills);
    setAlloc(Object.fromEntries(bills.map((b) => [b.id, String(allocations.find((a) => a.id === b.id)?.amount ?? "")])));
  };

  const submit = () =>
    startTransition(async () => {
      const allocations = bills.filter((b) => Number(alloc[b.id]) > 0).map((b) => ({ billId: b.id, amount: Number(alloc[b.id]) }));
      const result = await recordBillPaymentAction({ branchId, vendorId, paymentDate: date, paymentAccountId: accountId, amount: total, reference, allocations });
      if (!result.ok) {
        const first = Object.values(result.error.fieldErrors ?? {}).find((m) => m?.[0])?.[0];
        toast.error(first ?? result.error.message);
        return;
      }
      toast.success(`Payment ${result.data.number} posted`);
      setAlloc({});
      setReference("");
    });

  return (
    <div className="grid gap-3">
      {branches.length > 1 ? (
        <Field label="Branch" htmlFor="p-branch">
          <NativeSelect
            id="p-branch"
            value={branchId}
            onChange={(e) => {
              setBranchId(e.target.value);
              setVendorId("");
              setAlloc({});
            }}
          >
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </NativeSelect>
        </Field>
      ) : null}
      <Field label="Vendor" htmlFor="p-vendor" hint={vendorsWithBills.length ? undefined : "No vendor has open bills in this branch."}>
        <NativeSelect
          id="p-vendor"
          value={vendorId}
          onChange={(e) => {
            setVendorId(e.target.value);
            setAlloc({});
          }}
        >
          <option value="">Choose…</option>
          {vendorsWithBills.map((v) => (
            <option key={v.id} value={v.id}>
              {v.name}
            </option>
          ))}
        </NativeSelect>
      </Field>
      {bills.length ? (
        <div className="grid gap-2 rounded-md border p-2">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Open bills · {formatIDR(owed)} owed</span>
            <span className="flex gap-1">
              <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={fillAll}>
                Pay all
              </Button>
              <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={spread}>
                <Wand2 /> Oldest first
              </Button>
            </span>
          </div>
          {bills.map((b) => (
            <div key={b.id} className="grid grid-cols-[1fr_8rem] items-center gap-2 text-sm">
              <span>
                <span className="font-mono text-xs">{b.number}</span>
                <span className="block text-xs text-muted-foreground">
                  due {b.dueDate} · {formatIDR(b.outstanding)}
                  {b.vendorInvoiceNo ? ` · ${b.vendorInvoiceNo}` : ""}
                </span>
              </span>
              <Input
                aria-label={`Pay on ${b.number}`}
                type="number"
                min={0}
                max={b.outstanding}
                step={1000}
                className="h-8 text-right"
                value={alloc[b.id] ?? ""}
                onChange={(e) => setAlloc((a) => ({ ...a, [b.id]: e.target.value }))}
              />
            </div>
          ))}
        </div>
      ) : null}
      <div className="grid grid-cols-2 gap-3">
        <Field label="Paid on" htmlFor="p-date">
          <Input id="p-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field label="Reference" htmlFor="p-ref" hint="Transfer no.">
          <Input id="p-ref" value={reference} onChange={(e) => setReference(e.target.value)} />
        </Field>
      </div>
      <Field label="Paid from" htmlFor="p-account">
        <NativeSelect id="p-account" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
          {cashAccounts.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <Button disabled={pending || !vendorId || total <= 0} onClick={submit}>
        {pending ? <Loader2 className="animate-spin" /> : null} Pay {formatIDR(total)}
      </Button>
    </div>
  );
}
