"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { useFieldArray, useForm, type FieldPath } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { createInvoiceAction } from "@/lib/actions/billing.actions";
import { INVOICE_ITEM_LABEL, INVOICE_ITEM_TYPES } from "@/lib/constants/billing";
import { addDaysToKey, dateKeyInZone, DEFAULT_TIMEZONE } from "@/lib/utils/dates";
import { formatIDR } from "@/lib/utils/money";
import { manualInvoiceSchema, type ManualInvoiceFormValues, type ManualInvoiceInput } from "@/lib/validations/billing";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, fieldA11y } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";

export interface GuardianOption {
  id: string;
  branchId: string;
  label: string;
  students: { id: string; fullName: string }[];
}

const num = (v: unknown) => (v === "" || v === null || v === undefined ? undefined : Number(v));

export function InvoiceForm({ branches, guardians }: { branches: { id: string; name: string }[]; guardians: GuardianOption[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const today = dateKeyInZone(new Date(), DEFAULT_TIMEZONE);

  const { register, control, handleSubmit, watch, setError, formState } = useForm<ManualInvoiceFormValues, unknown, ManualInvoiceInput>({
    resolver: zodResolver(manualInvoiceSchema),
    defaultValues: {
      branchId: branches.length === 1 ? branches[0]!.id : "",
      guardianId: "",
      studentId: "",
      issueDate: today,
      dueDate: addDaysToKey(today, 7),
      lines: [{ type: "TUITION", description: "", quantity: 1, unitPrice: 0, discount: 0 }],
      taxRatePercent: 0,
      notes: "",
      issueNow: true,
    },
  });
  const { fields, append, remove } = useFieldArray({ control, name: "lines" });
  const errors = formState.errors;
  const branchId = watch("branchId");
  const guardianId = watch("guardianId");
  const lines = watch("lines");
  const tax = Number(watch("taxRatePercent") ?? 0);

  const branchGuardians = guardians.filter((g) => g.branchId === branchId);
  const students = guardians.find((g) => g.id === guardianId)?.students ?? [];
  const net = lines.reduce((s, l) => s + (Number(l.quantity) || 0) * (Number(l.unitPrice) || 0) - (Number(l.discount) || 0), 0);
  const total = net + Math.round((net * tax) / 100);

  const onSubmit = handleSubmit((values) =>
    startTransition(async () => {
      const result = await createInvoiceAction(values);
      if (!result.ok) {
        for (const [field, messages] of Object.entries(result.error.fieldErrors ?? {})) {
          if (messages?.[0]) setError(field as FieldPath<ManualInvoiceFormValues>, { message: messages[0] });
        }
        toast.error(result.error.message);
        return;
      }
      toast.success(result.data.number ? `Invoice ${result.data.number} issued` : "Draft saved");
      router.push(`/billing/invoices/${result.data.invoiceId}`);
    }),
  );

  return (
    <form onSubmit={onSubmit} noValidate className="grid max-w-4xl gap-6">
      <Card>
        <CardHeader>
          <CardTitle>Bill to</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-5 sm:grid-cols-3">
          <Field label="Branch" htmlFor="branchId" error={errors.branchId?.message}>
            <NativeSelect {...fieldA11y("branchId", errors.branchId?.message)} {...register("branchId")}>
              <option value="">Select branch</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Guardian (payer)" htmlFor="guardianId" error={errors.guardianId?.message}>
            <NativeSelect disabled={!branchId} {...fieldA11y("guardianId", errors.guardianId?.message)} {...register("guardianId")}>
              <option value="">Select guardian</option>
              {branchGuardians.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.label}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Student" htmlFor="studentId" error={errors.studentId?.message} hint="Optional">
            <NativeSelect disabled={!guardianId} {...fieldA11y("studentId", errors.studentId?.message)} {...register("studentId")}>
              <option value="">—</option>
              {students.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.fullName}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Issue date" htmlFor="issueDate" error={errors.issueDate?.message}>
            <Input type="date" {...fieldA11y("issueDate", errors.issueDate?.message)} {...register("issueDate")} />
          </Field>
          <Field label="Due date" htmlFor="dueDate" error={errors.dueDate?.message}>
            <Input type="date" {...fieldA11y("dueDate", errors.dueDate?.message)} {...register("dueDate")} />
          </Field>
          <Field label="Tax %" htmlFor="taxRatePercent" hint="Education services are usually PPN-exempt">
            <Input type="number" min={0} max={100} step={0.5} {...fieldA11y("taxRatePercent")} {...register("taxRatePercent", { setValueAs: num })} />
          </Field>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Lines</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3">
          {errors.lines?.root?.message || errors.lines?.message ? (
            <p role="alert" className="text-sm text-destructive">
              {errors.lines?.root?.message ?? errors.lines?.message}
            </p>
          ) : null}
          {fields.map((f, i) => {
            const e = errors.lines?.[i];
            return (
              <div key={f.id} className="grid items-end gap-3 rounded-lg border p-3 sm:grid-cols-[9rem_1fr_5rem_8rem_7rem_auto]">
                <Field label="Type" htmlFor={`lines.${i}.type`}>
                  <NativeSelect id={`lines.${i}.type`} {...register(`lines.${i}.type`)}>
                    {INVOICE_ITEM_TYPES.filter((t) => t !== "DISCOUNT").map((t) => (
                      <option key={t} value={t}>
                        {INVOICE_ITEM_LABEL[t]}
                      </option>
                    ))}
                  </NativeSelect>
                </Field>
                <Field label="Description" htmlFor={`lines.${i}.description`} error={e?.description?.message}>
                  <Input id={`lines.${i}.description`} placeholder="e.g. LEGO SPIKE Essential kit" {...register(`lines.${i}.description`)} />
                </Field>
                <Field label="Qty" htmlFor={`lines.${i}.quantity`} error={e?.quantity?.message}>
                  <Input id={`lines.${i}.quantity`} type="number" min={1} {...register(`lines.${i}.quantity`, { setValueAs: num })} />
                </Field>
                <Field label="Unit price" htmlFor={`lines.${i}.unitPrice`} error={e?.unitPrice?.message}>
                  <Input id={`lines.${i}.unitPrice`} type="number" min={0} step={1000} {...register(`lines.${i}.unitPrice`, { setValueAs: num })} />
                </Field>
                <Field label="Discount" htmlFor={`lines.${i}.discount`} error={e?.discount?.message}>
                  <Input id={`lines.${i}.discount`} type="number" min={0} step={1000} {...register(`lines.${i}.discount`, { setValueAs: num })} />
                </Field>
                <Button type="button" variant="ghost" size="icon" aria-label="Remove line" disabled={fields.length === 1} onClick={() => remove(i)}>
                  <Trash2 />
                </Button>
              </div>
            );
          })}
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="justify-self-start"
            onClick={() => append({ type: "TUITION", description: "", quantity: 1, unitPrice: 0, discount: 0 })}
          >
            <Plus /> Add line
          </Button>
          <Field label="Notes on the invoice" htmlFor="notes">
            <Textarea rows={2} {...fieldA11y("notes")} {...register("notes")} />
          </Field>
        </CardContent>
        <CardFooter className="flex-wrap justify-between gap-3">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="size-4 accent-[var(--primary)]" {...register("issueNow")} /> Issue now and send to the parent
          </label>
          <div className="flex items-center gap-4">
            <span className="text-sm">
              Total <span className="font-semibold tabular-nums">{formatIDR(Math.max(0, total))}</span>
            </span>
            <Button type="submit" disabled={pending}>
              {pending ? <Loader2 className="animate-spin" /> : null} Save invoice
            </Button>
          </div>
        </CardFooter>
      </Card>
    </form>
  );
}
