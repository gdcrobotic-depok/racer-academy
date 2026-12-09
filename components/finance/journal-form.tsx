"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { useFieldArray, useForm, type FieldPath } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { postManualJournalAction } from "@/lib/actions/finance.actions";
import { JOURNAL_SOURCE_LABEL, MANUAL_JOURNAL_SOURCES } from "@/lib/constants/finance";
import { formatIDR } from "@/lib/utils/money";
import { manualJournalSchema, type ManualJournalFormValues, type ManualJournalInput } from "@/lib/validations/finance";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter } from "@/components/ui/card";
import { Field, fieldA11y } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";

const num = (v: unknown) => (v === "" || v === null || v === undefined ? 0 : Number(v));
type Option = { id: string; label: string };

export function JournalForm({ accounts, branches, today }: { accounts: Option[]; branches: { id: string; name: string }[]; today: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const { register, control, handleSubmit, watch, setError, formState } = useForm<ManualJournalFormValues, unknown, ManualJournalInput>({
    resolver: zodResolver(manualJournalSchema),
    defaultValues: {
      branchId: branches.length === 1 ? branches[0]!.id : "",
      entryDate: today,
      description: "",
      sourceType: "ADJUSTMENT",
      lines: [
        { accountId: "", debit: 0, credit: 0, memo: "" },
        { accountId: "", debit: 0, credit: 0, memo: "" },
      ],
    },
  });
  const { fields, append, remove } = useFieldArray({ control, name: "lines" });
  const errors = formState.errors;
  const lines = watch("lines");
  const debit = lines.reduce((s, l) => s + (Number(l.debit) || 0), 0);
  const credit = lines.reduce((s, l) => s + (Number(l.credit) || 0), 0);
  const balanced = debit === credit && debit > 0;

  const onSubmit = handleSubmit((values) =>
    startTransition(async () => {
      const result = await postManualJournalAction(values);
      if (!result.ok) {
        for (const [field, messages] of Object.entries(result.error.fieldErrors ?? {})) {
          if (messages?.[0]) setError(field as FieldPath<ManualJournalFormValues>, { message: messages[0] });
        }
        toast.error(result.error.message);
        return;
      }
      toast.success(`Posted ${result.data.number}`);
      router.push(`/finance/journals/${result.data.entryId}`);
    }),
  );

  return (
    <form onSubmit={onSubmit} noValidate>
      <Card>
        <CardContent className="grid gap-5">
          <div className="grid gap-4 sm:grid-cols-3">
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
            <Field label="Date" htmlFor="entryDate" error={errors.entryDate?.message}>
              <Input type="date" {...fieldA11y("entryDate", errors.entryDate?.message)} {...register("entryDate")} />
            </Field>
            <Field label="Type" htmlFor="sourceType">
              <NativeSelect {...fieldA11y("sourceType")} {...register("sourceType")}>
                {MANUAL_JOURNAL_SOURCES.map((s) => (
                  <option key={s} value={s}>
                    {JOURNAL_SOURCE_LABEL[s]}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          </div>
          <Field label="Description" htmlFor="description" error={errors.description?.message}>
            <Input placeholder="e.g. October depreciation of lab equipment" {...fieldA11y("description", errors.description?.message)} {...register("description")} />
          </Field>

          <div className="grid gap-2">
            <div className="hidden grid-cols-[1fr_9rem_9rem_1fr_auto] gap-2 px-1 text-xs font-medium text-muted-foreground sm:grid">
              <span>Account</span>
              <span className="text-right">Debit</span>
              <span className="text-right">Credit</span>
              <span>Memo</span>
              <span className="w-9" />
            </div>
            {fields.map((f, i) => (
              <div key={f.id} className="grid gap-2 rounded-md border p-2 sm:grid-cols-[1fr_9rem_9rem_1fr_auto] sm:border-0 sm:p-0">
                <NativeSelect aria-label={`Account, line ${i + 1}`} aria-invalid={errors.lines?.[i]?.accountId ? true : undefined} {...register(`lines.${i}.accountId`)}>
                  <option value="">Account…</option>
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.label}
                    </option>
                  ))}
                </NativeSelect>
                <Input type="number" min={0} className="text-right" aria-label={`Debit, line ${i + 1}`} {...register(`lines.${i}.debit`, { setValueAs: num })} />
                <Input type="number" min={0} className="text-right" aria-label={`Credit, line ${i + 1}`} {...register(`lines.${i}.credit`, { setValueAs: num })} />
                <Input placeholder="Memo" aria-label={`Memo, line ${i + 1}`} {...register(`lines.${i}.memo`)} />
                <Button type="button" variant="ghost" size="icon" aria-label="Remove line" disabled={fields.length <= 2} onClick={() => remove(i)}>
                  <Trash2 />
                </Button>
                {errors.lines?.[i]?.debit?.message || errors.lines?.[i]?.accountId?.message ? (
                  <p className="text-xs text-destructive sm:col-span-5">{errors.lines?.[i]?.debit?.message ?? "Choose an account"}</p>
                ) : null}
              </div>
            ))}
            <Button type="button" variant="outline" size="sm" className="justify-self-start" onClick={() => append({ accountId: "", debit: 0, credit: 0, memo: "" })}>
              <Plus /> Add line
            </Button>
          </div>
        </CardContent>
        <CardFooter className="flex-wrap justify-between gap-3">
          <p className={`text-sm tabular-nums ${balanced ? "text-success" : "text-muted-foreground"}`} aria-live="polite">
            Debit {formatIDR(debit)} · Credit {formatIDR(credit)}
            {balanced ? " · balanced" : debit !== credit ? ` · difference ${formatIDR(Math.abs(debit - credit))}` : ""}
          </p>
          {errors.lines?.root?.message || errors.lines?.message ? (
            <p className="text-sm text-destructive">{errors.lines?.root?.message ?? errors.lines?.message}</p>
          ) : null}
          <Button type="submit" disabled={pending || !balanced}>
            {pending ? <Loader2 className="animate-spin" /> : null} Post entry
          </Button>
        </CardFooter>
      </Card>
    </form>
  );
}
