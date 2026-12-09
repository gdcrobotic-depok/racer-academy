"use client";

import { useTransition } from "react";
import { useForm, type FieldPath } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { createAccountAction } from "@/lib/actions/finance.actions";
import { ACCOUNT_SUBTYPE_LABEL, ACCOUNT_SUBTYPES, ACCOUNT_TYPE_LABEL, ACCOUNT_TYPES } from "@/lib/constants/finance";
import { accountSchema, type AccountFormValues, type AccountInput } from "@/lib/validations/finance";
import { Button } from "@/components/ui/button";
import { Field, fieldA11y } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";

const DEFAULT_NORMAL: Record<string, "DEBIT" | "CREDIT"> = {
  ASSET: "DEBIT",
  EXPENSE: "DEBIT",
  LIABILITY: "CREDIT",
  EQUITY: "CREDIT",
  REVENUE: "CREDIT",
};

export function AccountForm({ parents }: { parents: { id: string; label: string; type: string }[] }) {
  const [pending, startTransition] = useTransition();
  const { register, handleSubmit, watch, setValue, reset, setError, formState } = useForm<AccountFormValues, unknown, AccountInput>({
    resolver: zodResolver(accountSchema),
    defaultValues: { code: "", name: "", type: "EXPENSE", subtype: "OPERATING_EXPENSE", normalBalance: "DEBIT", cashFlowCategory: "", parentId: "" },
  });
  const errors = formState.errors;
  const type = watch("type");

  const onSubmit = handleSubmit((values) =>
    startTransition(async () => {
      const result = await createAccountAction(values);
      if (!result.ok) {
        for (const [field, messages] of Object.entries(result.error.fieldErrors ?? {})) {
          if (messages?.[0]) setError(field as FieldPath<AccountFormValues>, { message: messages[0] });
        }
        toast.error(result.error.code === "CONFLICT" ? "That account code already exists." : result.error.message);
        return;
      }
      toast.success("Account added");
      reset();
    }),
  );

  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-4">
      <div className="grid grid-cols-[7rem_1fr] gap-3">
        <Field label="Code" htmlFor="code" error={errors.code?.message}>
          <Input placeholder="6-2200" {...fieldA11y("code", errors.code?.message)} {...register("code")} />
        </Field>
        <Field label="Name" htmlFor="name" error={errors.name?.message}>
          <Input {...fieldA11y("name", errors.name?.message)} {...register("name")} />
        </Field>
      </div>
      <Field label="Type" htmlFor="type">
        <NativeSelect
          {...fieldA11y("type")}
          {...register("type", { onChange: (e) => setValue("normalBalance", DEFAULT_NORMAL[e.target.value] ?? "DEBIT") })}
        >
          {ACCOUNT_TYPES.map((t) => (
            <option key={t} value={t}>
              {ACCOUNT_TYPE_LABEL[t]}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <Field label="Report group" htmlFor="subtype">
        <NativeSelect {...fieldA11y("subtype")} {...register("subtype")}>
          {ACCOUNT_SUBTYPES.map((s) => (
            <option key={s} value={s}>
              {ACCOUNT_SUBTYPE_LABEL[s]}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Normal balance" htmlFor="normalBalance">
          <NativeSelect {...fieldA11y("normalBalance")} {...register("normalBalance")}>
            <option value="DEBIT">Debit</option>
            <option value="CREDIT">Credit</option>
          </NativeSelect>
        </Field>
        <Field label="Cash flow" htmlFor="cashFlowCategory" hint="Balance-sheet accounts">
          <NativeSelect {...fieldA11y("cashFlowCategory")} {...register("cashFlowCategory")}>
            <option value="">—</option>
            <option value="CASH_EQUIVALENT">Cash / bank</option>
            <option value="OPERATING">Operating</option>
            <option value="INVESTING">Investing</option>
            <option value="FINANCING">Financing</option>
          </NativeSelect>
        </Field>
      </div>
      <Field label="Parent (header)" htmlFor="parentId" error={errors.parentId?.message}>
        <NativeSelect {...fieldA11y("parentId", errors.parentId?.message)} {...register("parentId")}>
          <option value="">None</option>
          {parents
            .filter((p) => p.type === type)
            .map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
        </NativeSelect>
      </Field>
      <Button type="submit" disabled={pending}>
        {pending ? <Loader2 className="animate-spin" /> : null} Add account
      </Button>
    </form>
  );
}
