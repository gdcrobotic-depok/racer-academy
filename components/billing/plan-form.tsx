"use client";

import { useTransition } from "react";
import { useForm, type FieldPath } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { createPlanAction } from "@/lib/actions/billing.actions";
import { BILLING_CYCLE_LABEL, BILLING_CYCLES } from "@/lib/constants/billing";
import { planSchema, type PlanFormValues, type PlanInput } from "@/lib/validations/billing";
import { Button } from "@/components/ui/button";
import { Field, fieldA11y } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";

const num = (v: unknown) => (v === "" || v === null || v === undefined ? undefined : Number(v));

export function PlanForm({
  courses,
  branches,
  allowAllBranches,
}: {
  courses: { id: string; name: string }[];
  branches: { id: string; name: string }[];
  allowAllBranches: boolean;
}) {
  const [pending, startTransition] = useTransition();
  const { register, handleSubmit, watch, reset, setError, formState } = useForm<PlanFormValues, unknown, PlanInput>({
    resolver: zodResolver(planSchema),
    defaultValues: {
      code: "",
      name: "",
      courseId: "",
      branchId: allowAllBranches ? "" : (branches[0]?.id ?? ""),
      cycle: "MONTHLY",
      registrationFee: 0,
      taxRatePercent: 0,
    },
  });
  const errors = formState.errors;
  const cycle = watch("cycle");

  const onSubmit = handleSubmit((values) =>
    startTransition(async () => {
      const result = await createPlanAction(values);
      if (!result.ok) {
        for (const [field, messages] of Object.entries(result.error.fieldErrors ?? {})) {
          if (messages?.[0]) setError(field as FieldPath<PlanFormValues>, { message: messages[0] });
        }
        toast.error(result.error.code === "CONFLICT" ? "That plan code already exists." : result.error.message);
        return;
      }
      toast.success("Plan created");
      reset();
    }),
  );

  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-4">
      <div className="grid grid-cols-[8rem_1fr] gap-3">
        <Field label="Code" htmlFor="code" error={errors.code?.message}>
          <Input placeholder="PY1-MONTHLY" {...fieldA11y("code", errors.code?.message)} {...register("code")} />
        </Field>
        <Field label="Name" htmlFor="name" error={errors.name?.message}>
          <Input placeholder="Python 1 — monthly" {...fieldA11y("name", errors.name?.message)} {...register("name")} />
        </Field>
      </div>
      <Field label="Course" htmlFor="courseId" hint="Empty = any course">
        <NativeSelect {...fieldA11y("courseId")} {...register("courseId")}>
          <option value="">Any course</option>
          {courses.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <Field label="Branch" htmlFor="branchId">
        <NativeSelect {...fieldA11y("branchId")} {...register("branchId")}>
          {allowAllBranches ? <option value="">All branches</option> : null}
          {branches.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <Field label="Billing cycle" htmlFor="cycle">
        <NativeSelect {...fieldA11y("cycle")} {...register("cycle")}>
          {BILLING_CYCLES.map((c) => (
            <option key={c} value={c}>
              {BILLING_CYCLE_LABEL[c]}
            </option>
          ))}
        </NativeSelect>
      </Field>
      {cycle === "TERM" ? (
        <Field label="Term length (months)" htmlFor="termMonths" error={errors.termMonths?.message}>
          <Input type="number" min={1} max={24} {...fieldA11y("termMonths", errors.termMonths?.message)} {...register("termMonths", { setValueAs: num })} />
        </Field>
      ) : null}
      {cycle === "PACKAGE" ? (
        <Field label="Sessions included" htmlFor="sessionsIncluded" error={errors.sessionsIncluded?.message}>
          <Input type="number" min={1} {...fieldA11y("sessionsIncluded", errors.sessionsIncluded?.message)} {...register("sessionsIncluded", { setValueAs: num })} />
        </Field>
      ) : null}
      <div className="grid grid-cols-2 gap-3">
        <Field label="Price (IDR)" htmlFor="price" error={errors.price?.message}>
          <Input type="number" min={0} step={10000} {...fieldA11y("price", errors.price?.message)} {...register("price", { setValueAs: num })} />
        </Field>
        <Field label="Registration fee" htmlFor="registrationFee" error={errors.registrationFee?.message} hint="First invoice only">
          <Input type="number" min={0} step={10000} {...fieldA11y("registrationFee")} {...register("registrationFee", { setValueAs: num })} />
        </Field>
      </div>
      <Field label="Tax %" htmlFor="taxRatePercent">
        <Input type="number" min={0} max={100} step={0.5} {...fieldA11y("taxRatePercent")} {...register("taxRatePercent", { setValueAs: num })} />
      </Field>
      <Button type="submit" disabled={pending}>
        {pending ? <Loader2 className="animate-spin" /> : null} Create plan
      </Button>
    </form>
  );
}
