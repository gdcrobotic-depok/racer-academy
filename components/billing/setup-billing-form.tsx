"use client";

import { useState, useTransition } from "react";
import { Loader2, Receipt } from "lucide-react";
import { toast } from "sonner";
import { createSubscriptionAction } from "@/lib/actions/billing.actions";
import { BILLING_CYCLE_LABEL, type BillingCycleValue } from "@/lib/constants/billing";
import { formatIDR } from "@/lib/utils/money";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";

export interface PlanOption {
  id: string;
  name: string;
  cycle: BillingCycleValue;
  price: number;
  courseId: string | null;
}

interface Props {
  enrollmentId: string;
  plans: PlanOption[];
  guardians: { id: string; name: string; isBilling: boolean }[];
  defaultStartDate: string;
}

export function SetupBillingForm({ enrollmentId, plans, guardians, defaultStartDate }: Props) {
  const [open, setOpen] = useState(false);
  const [planId, setPlanId] = useState(plans[0]?.id ?? "");
  const [guardianId, setGuardianId] = useState(guardians.find((g) => g.isBilling)?.id ?? guardians[0]?.id ?? "");
  const [startDate, setStartDate] = useState(defaultStartDate);
  const [discountPercent, setDiscount] = useState("0");
  const [priceOverride, setPriceOverride] = useState("");
  const [billNow, setBillNow] = useState(true);
  const [pending, startTransition] = useTransition();
  const plan = plans.find((p) => p.id === planId);

  if (!open) {
    return (
      <Button size="sm" variant="outline" className="justify-self-start" onClick={() => setOpen(true)} disabled={plans.length === 0}>
        <Receipt /> {plans.length ? "Set up billing" : "No plan for this course"}
      </Button>
    );
  }

  const submit = () =>
    startTransition(async () => {
      const result = await createSubscriptionAction({
        enrollmentId,
        planId,
        guardianId,
        startDate,
        discountPercent: Number(discountPercent) || 0,
        priceOverride: priceOverride ? Number(priceOverride) : undefined,
        paymentTermDays: 7,
        billNow,
      });
      if (!result.ok) {
        toast.error(Object.values(result.error.fieldErrors ?? {}).find((m) => m?.[0])?.[0] ?? result.error.message);
        return;
      }
      toast.success(
        result.data.invoiceNumber ? `Billing set up — invoice ${result.data.invoiceNumber} sent` : "Billing set up — first invoice will be issued automatically",
      );
      setOpen(false);
    });

  return (
    <div className="grid gap-3 rounded-lg border p-3">
      <Field label="Plan" htmlFor={`plan-${enrollmentId}`}>
        <NativeSelect id={`plan-${enrollmentId}`} value={planId} onChange={(e) => setPlanId(e.target.value)}>
          {plans.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name} · {formatIDR(p.price)} · {BILLING_CYCLE_LABEL[p.cycle]}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Payer" htmlFor={`payer-${enrollmentId}`}>
          <NativeSelect id={`payer-${enrollmentId}`} value={guardianId} onChange={(e) => setGuardianId(e.target.value)}>
            {guardians.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label="Billing starts" htmlFor={`start-${enrollmentId}`}>
          <Input id={`start-${enrollmentId}`} type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
        </Field>
        <Field label="Discount %" htmlFor={`disc-${enrollmentId}`} hint="Sibling / early-bird">
          <Input id={`disc-${enrollmentId}`} type="number" min={0} max={100} value={discountPercent} onChange={(e) => setDiscount(e.target.value)} />
        </Field>
        <Field label="Custom price" htmlFor={`price-${enrollmentId}`} hint={plan ? `Plan: ${formatIDR(plan.price)}` : undefined}>
          <Input id={`price-${enrollmentId}`} type="number" min={0} step={10000} value={priceOverride} onChange={(e) => setPriceOverride(e.target.value)} />
        </Field>
      </div>
      <label className="flex items-center gap-2">
        <input type="checkbox" className="size-4 accent-[var(--primary)]" checked={billNow} onChange={(e) => setBillNow(e.target.checked)} />
        Issue the first invoice now (when it starts within 7 days)
      </label>
      <div className="flex justify-end gap-2">
        <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>
          Cancel
        </Button>
        <Button size="sm" disabled={pending || !planId || !guardianId} onClick={submit}>
          {pending ? <Loader2 className="animate-spin" /> : null} Save
        </Button>
      </div>
    </div>
  );
}
