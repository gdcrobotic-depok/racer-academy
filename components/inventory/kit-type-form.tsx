"use client";

import { useTransition } from "react";
import { useForm, type FieldPath } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2, Plus } from "lucide-react";
import { toast } from "sonner";
import { createKitTypeAction } from "@/lib/actions/kit.actions";
import { createKitTypeSchema, type CreateKitTypeFormValues, type CreateKitTypeInput } from "@/lib/validations/kit";
import { Button } from "@/components/ui/button";
import { Field, fieldA11y } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

const toNumber = (v: unknown) => (v === "" || v === null || v === undefined ? undefined : Number(v));

export function KitTypeForm() {
  const [pending, startTransition] = useTransition();
  const { register, handleSubmit, reset, setError, formState } = useForm<CreateKitTypeFormValues, unknown, CreateKitTypeInput>({
    resolver: zodResolver(createKitTypeSchema),
    defaultValues: { code: "", name: "", manufacturer: "" },
  });
  const errors = formState.errors;

  const onSubmit = handleSubmit((values) =>
    startTransition(async () => {
      const result = await createKitTypeAction(values);
      if (!result.ok) {
        for (const [field, messages] of Object.entries(result.error.fieldErrors ?? {})) {
          if (messages?.[0]) setError(field as FieldPath<CreateKitTypeFormValues>, { message: messages[0] });
        }
        toast.error(result.error.code === "CONFLICT" ? "That kit type code already exists." : result.error.message);
        return;
      }
      toast.success(`Kit type ${values.name} added`);
      reset({ code: "", name: "", manufacturer: "", unitCost: undefined, salePrice: undefined });
    }),
  );

  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-4">
      <Field label="Code" htmlFor="kt-code" hint="e.g. LEGO-SPIKE-PRIME" error={errors.code?.message}>
        <Input autoComplete="off" className="uppercase" {...fieldA11y("kt-code", errors.code?.message)} {...register("code")} />
      </Field>
      <Field label="Name" htmlFor="kt-name" error={errors.name?.message}>
        <Input autoComplete="off" {...fieldA11y("kt-name", errors.name?.message)} {...register("name")} />
      </Field>
      <Field label="Manufacturer" htmlFor="kt-manufacturer" hint="Optional">
        <Input autoComplete="off" {...fieldA11y("kt-manufacturer")} {...register("manufacturer")} />
      </Field>
      <div className="grid grid-cols-2 gap-4">
        <Field label="Unit cost (IDR)" htmlFor="kt-unitCost" error={errors.unitCost?.message}>
          <Input type="number" min={0} step={1000} {...fieldA11y("kt-unitCost", errors.unitCost?.message)} {...register("unitCost", { setValueAs: toNumber })} />
        </Field>
        <Field label="Sale price (IDR)" htmlFor="kt-salePrice" error={errors.salePrice?.message}>
          <Input type="number" min={0} step={1000} {...fieldA11y("kt-salePrice", errors.salePrice?.message)} {...register("salePrice", { setValueAs: toNumber })} />
        </Field>
      </div>
      <Button type="submit" variant="secondary" disabled={pending}>
        {pending ? <Loader2 className="animate-spin" /> : <Plus />} Add kit type
      </Button>
    </form>
  );
}
