"use client";

import { useTransition } from "react";
import { useForm, type FieldPath } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { createExpenseAction } from "@/lib/actions/finance.actions";
import { expenseSchema, type ExpenseFormValues, type ExpenseInput } from "@/lib/validations/finance";
import { Button } from "@/components/ui/button";
import { Field, fieldA11y } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";

type Option = { id: string; label: string };
const num = (v: unknown) => (v === "" || v === null || v === undefined ? 0 : Number(v));

export function ExpenseForm({
  branches,
  categories,
  cashAccounts,
  today,
}: {
  branches: { id: string; name: string }[];
  categories: Option[];
  cashAccounts: Option[];
  today: string;
}) {
  const [pending, startTransition] = useTransition();
  const { register, handleSubmit, watch, reset, getValues, setError, formState } = useForm<ExpenseFormValues, unknown, ExpenseInput>({
    resolver: zodResolver(expenseSchema),
    defaultValues: {
      branchId: branches.length === 1 ? branches[0]!.id : "",
      expenseDate: today,
      categoryAccountId: "",
      vendorName: "",
      description: "",
      taxAmount: 0,
      payNow: true,
      paymentAccountId: cashAccounts[0]?.id ?? "",
    },
  });
  const errors = formState.errors;
  const payNow = watch("payNow");

  const onSubmit = handleSubmit((values) =>
    startTransition(async () => {
      const result = await createExpenseAction(values);
      if (!result.ok) {
        for (const [field, messages] of Object.entries(result.error.fieldErrors ?? {})) {
          if (messages?.[0]) setError(field as FieldPath<ExpenseFormValues>, { message: messages[0] });
        }
        toast.error(result.error.message);
        return;
      }
      toast.success(values.payNow ? "Expense recorded and posted" : "Expense recorded as payable");
      const keep = getValues();
      reset({ ...keep, vendorName: "", description: "", amount: undefined, taxAmount: 0 });
    }),
  );

  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-4">
      {branches.length > 1 ? (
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
      ) : null}
      <Field label="Category" htmlFor="categoryAccountId" error={errors.categoryAccountId?.message}>
        <NativeSelect {...fieldA11y("categoryAccountId", errors.categoryAccountId?.message)} {...register("categoryAccountId")}>
          <option value="">Choose…</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Date" htmlFor="expenseDate" error={errors.expenseDate?.message}>
          <Input type="date" {...fieldA11y("expenseDate", errors.expenseDate?.message)} {...register("expenseDate")} />
        </Field>
        <Field label="Vendor" htmlFor="vendorName">
          <Input placeholder="PLN, landlord…" {...fieldA11y("vendorName")} {...register("vendorName")} />
        </Field>
      </div>
      <Field label="Description" htmlFor="description" error={errors.description?.message}>
        <Input placeholder="October electricity" {...fieldA11y("description", errors.description?.message)} {...register("description")} />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Amount (IDR)" htmlFor="amount" error={errors.amount?.message}>
          <Input type="number" min={1} step={1000} {...fieldA11y("amount", errors.amount?.message)} {...register("amount", { setValueAs: num })} />
        </Field>
        <Field label="Input tax" htmlFor="taxAmount" hint="Optional (PPN masukan)">
          <Input type="number" min={0} step={1000} {...fieldA11y("taxAmount")} {...register("taxAmount", { setValueAs: num })} />
        </Field>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" className="size-4 accent-[var(--primary)]" {...register("payNow")} /> Already paid
      </label>
      {payNow ? (
        <Field label="Paid from" htmlFor="paymentAccountId" error={errors.paymentAccountId?.message}>
          <NativeSelect {...fieldA11y("paymentAccountId", errors.paymentAccountId?.message)} {...register("paymentAccountId")}>
            {cashAccounts.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </NativeSelect>
        </Field>
      ) : (
        <p className="text-xs text-muted-foreground">Recorded as accounts payable; mark it paid when settled.</p>
      )}
      <Button type="submit" disabled={pending}>
        {pending ? <Loader2 className="animate-spin" /> : null} Record expense
      </Button>
    </form>
  );
}
