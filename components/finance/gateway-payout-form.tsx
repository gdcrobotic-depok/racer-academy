"use client";

import { useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { recordGatewayPayoutAction } from "@/lib/actions/finance.actions";
import { formatIDR } from "@/lib/utils/money";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";

export function GatewayPayoutForm({
  banks,
  branches,
  today,
}: {
  banks: { id: string; label: string }[];
  branches: { id: string; name: string }[];
  today: string;
}) {
  const [branchId, setBranchId] = useState(branches[0]?.id ?? "");
  const [bankAccountId, setBank] = useState(banks.find((b) => b.label.includes("Bank"))?.id ?? banks[0]?.id ?? "");
  const [payoutDate, setDate] = useState(today);
  const [gross, setGross] = useState("");
  const [fee, setFee] = useState("0");
  const [reference, setReference] = useState("");
  const [pending, startTransition] = useTransition();
  const net = (Number(gross) || 0) - (Number(fee) || 0);

  return (
    <div className="grid gap-3">
      {branches.length > 1 ? (
        <Field label="Branch" htmlFor="payout-branch">
          <NativeSelect id="payout-branch" value={branchId} onChange={(e) => setBranchId(e.target.value)}>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </NativeSelect>
        </Field>
      ) : null}
      <Field label="Received in" htmlFor="payout-bank">
        <NativeSelect id="payout-bank" value={bankAccountId} onChange={(e) => setBank(e.target.value)}>
          {banks.map((b) => (
            <option key={b.id} value={b.id}>
              {b.label}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Gross settled" htmlFor="payout-gross">
          <Input id="payout-gross" type="number" min={1} value={gross} onChange={(e) => setGross(e.target.value)} />
        </Field>
        <Field label="Gateway fee" htmlFor="payout-fee">
          <Input id="payout-fee" type="number" min={0} value={fee} onChange={(e) => setFee(e.target.value)} />
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Date" htmlFor="payout-date">
          <Input id="payout-date" type="date" value={payoutDate} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field label="Reference" htmlFor="payout-ref">
          <Input id="payout-ref" placeholder="Settlement ID" value={reference} onChange={(e) => setReference(e.target.value)} />
        </Field>
      </div>
      <p className="text-sm text-muted-foreground">Net to bank: {formatIDR(Math.max(0, net))}</p>
      <Button
        disabled={pending || !gross || net <= 0}
        onClick={() =>
          startTransition(async () => {
            const result = await recordGatewayPayoutAction({
              branchId,
              bankAccountId,
              payoutDate,
              grossAmount: Number(gross),
              feeAmount: Number(fee) || 0,
              reference,
            });
            if (!result.ok) {
              toast.error(Object.values(result.error.fieldErrors ?? {}).find((m) => m?.[0])?.[0] ?? result.error.message);
              return;
            }
            toast.success(`Posted ${result.data.number}`);
            setGross("");
            setFee("0");
            setReference("");
          })
        }
      >
        {pending ? <Loader2 className="animate-spin" /> : null} Record settlement
      </Button>
    </div>
  );
}
