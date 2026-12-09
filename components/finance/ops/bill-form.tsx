"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { useFieldArray, useForm, type FieldPath } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { createBillAction } from "@/lib/actions/finance-ops.actions";
import { addDaysToKey } from "@/lib/utils/dates";
import { formatIDR } from "@/lib/utils/money";
import { billSchema, type BillFormValues, type BillInput } from "@/lib/validations/finance-ops";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, fieldA11y } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";

export interface VendorOption {
  id: string;
  label: string;
  paymentTermDays: number;
  defaultAccountId: string | null;
}

const num = (v: unknown) => (v === "" || v === null || v === undefined ? 0 : Number(v));

export function BillForm({
  branches,
  vendors,
  accounts,
  today,
}: {
  branches: { id: string; name: string }[];
  vendors: VendorOption[];
  accounts: { id: string; label: string }[];
  today: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const { register, control, handleSubmit, watch, setValue, getValues, setError, formState } = useForm<BillFormValues, unknown, BillInput>({
    resolver: zodResolver(billSchema),
    defaultValues: {
      branchId: branches[0]?.id ?? "",
      vendorId: "",
      vendorInvoiceNo: "",
      billDate: today,
      dueDate: addDaysToKey(today, 30),
      lines: [{ accountId: "", description: "", amount: 0 }],
      taxAmount: 0,
      notes: "",
      approve: true,
    },
  });
  const { fields, append, remove } = useFieldArray({ control, name: "lines" });
  const errors = formState.errors;
  const lines = watch("lines");
  const subtotal = lines.reduce((s, l) => s + (Number(l.amount) || 0), 0);
  const total = subtotal + (Number(watch("taxAmount")) || 0);

  const onVendor = (vendorId: string) => {
    const v = vendors.find((x) => x.id === vendorId);
    if (!v) return;
    setValue("dueDate", addDaysToKey(getValues("billDate"), v.paymentTermDays));
    if (v.defaultAccountId) {
      getValues("lines").forEach((l, i) => {
        if (!l.accountId) setValue(`lines.${i}.accountId`, v.defaultAccountId!);
      });
    }
  };

  const onSubmit = handleSubmit((values) =>
    startTransition(async () => {
      const result = await createBillAction(values);
      if (!result.ok) {
        for (const [field, messages] of Object.entries(result.error.fieldErrors ?? {})) {
          if (messages?.[0]) setError(field as FieldPath<BillFormValues>, { message: messages[0] });
        }
        toast.error(result.error.message);
        return;
      }
      toast.success(values.approve ? `Bill ${result.data.number} approved and posted to A/P` : `Draft ${result.data.number} saved`);
      router.push(`/finance/ap/bills/${result.data.id}`);
    }),
  );

  return (
    <form onSubmit={onSubmit} noValidate className="grid max-w-4xl gap-6">
      <Card>
        <CardHeader>
          <CardTitle>Vendor bill</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            {branches.length > 1 ? (
              <Field label="Branch" htmlFor="b-branch" error={errors.branchId?.message}>
                <NativeSelect {...fieldA11y("b-branch", errors.branchId?.message)} {...register("branchId")}>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
            ) : null}
            <Field label="Vendor" htmlFor="b-vendor" error={errors.vendorId?.message}>
              <NativeSelect {...fieldA11y("b-vendor", errors.vendorId?.message)} {...register("vendorId", { onChange: (e) => onVendor(e.target.value) })}>
                <option value="">Choose…</option>
                {vendors.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.label}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Vendor's invoice no." htmlFor="b-ref" hint="Optional">
              <Input {...fieldA11y("b-ref")} {...register("vendorInvoiceNo")} />
            </Field>
            <Field label="Bill date" htmlFor="b-date" error={errors.billDate?.message}>
              <Input type="date" {...fieldA11y("b-date", errors.billDate?.message)} {...register("billDate")} />
            </Field>
            <Field label="Due date" htmlFor="b-due" error={errors.dueDate?.message}>
              <Input type="date" {...fieldA11y("b-due", errors.dueDate?.message)} {...register("dueDate")} />
            </Field>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Lines</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3">
          {fields.map((f, i) => (
            <div key={f.id} className="grid gap-2 sm:grid-cols-[16rem_1fr_9rem_auto] sm:items-start">
              <NativeSelect aria-label={`Line ${i + 1} account`} aria-invalid={errors.lines?.[i]?.accountId ? true : undefined} {...register(`lines.${i}.accountId`)}>
                <option value="">Account…</option>
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.label}
                  </option>
                ))}
              </NativeSelect>
              <Input aria-label={`Line ${i + 1} description`} placeholder="Description" aria-invalid={errors.lines?.[i]?.description ? true : undefined} {...register(`lines.${i}.description`)} />
              <Input
                aria-label={`Line ${i + 1} amount`}
                type="number"
                min={1}
                step={1000}
                aria-invalid={errors.lines?.[i]?.amount ? true : undefined}
                {...register(`lines.${i}.amount`, { setValueAs: num })}
              />
              <Button type="button" variant="ghost" size="icon" aria-label="Remove line" disabled={fields.length === 1} onClick={() => remove(i)}>
                <Trash2 />
              </Button>
            </div>
          ))}
          {errors.lines?.message || errors.lines?.root?.message ? <p className="text-sm text-destructive">{errors.lines?.message ?? errors.lines?.root?.message}</p> : null}
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="justify-self-start"
            onClick={() => append({ accountId: vendors.find((v) => v.id === getValues("vendorId"))?.defaultAccountId ?? "", description: "", amount: 0 })}
          >
            <Plus /> Add line
          </Button>
          <div className="grid gap-1 border-t pt-3 text-sm sm:ml-auto sm:w-72">
            <p className="flex justify-between">
              <span>Subtotal</span> <span className="tabular-nums">{formatIDR(subtotal)}</span>
            </p>
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="b-tax">PPN masukan</label>
              <Input id="b-tax" type="number" min={0} step={1000} className="h-8 w-36 text-right" {...register("taxAmount", { setValueAs: num })} />
            </div>
            <p className="flex justify-between font-semibold">
              <span>Total</span> <span className="tabular-nums">{formatIDR(total)}</span>
            </p>
          </div>
          <Field label="Notes" htmlFor="b-notes" hint="Optional">
            <Textarea rows={2} {...fieldA11y("b-notes")} {...register("notes")} />
          </Field>
        </CardContent>
      </Card>

      <div className="flex flex-wrap items-center justify-end gap-3">
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="size-4 accent-[var(--primary)]" {...register("approve")} /> Approve now (posts Dr expense / Cr accounts payable)
        </label>
        <Button type="submit" disabled={pending}>
          {pending ? <Loader2 className="animate-spin" /> : null} Save bill
        </Button>
      </div>
    </form>
  );
}
