"use client";

import { useTransition } from "react";
import { useForm, type FieldPath } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2, PackagePlus } from "lucide-react";
import { toast } from "sonner";
import { createKitAction } from "@/lib/actions/kit.actions";
import { createKitSchema, type CreateKitFormValues, type CreateKitInput } from "@/lib/validations/kit";
import { Button } from "@/components/ui/button";
import { Field, fieldA11y } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";

const toNumber = (v: unknown) => (v === "" || v === null || v === undefined ? undefined : Number(v));

export function KitForm({
  branches,
  kitTypes,
}: {
  branches: { id: string; name: string }[];
  kitTypes: { id: string; name: string }[];
}) {
  const [pending, startTransition] = useTransition();
  const { register, handleSubmit, reset, getValues, setError, formState } = useForm<CreateKitFormValues, unknown, CreateKitInput>({
    resolver: zodResolver(createKitSchema),
    defaultValues: {
      branchId: branches.length === 1 ? branches[0]!.id : "",
      kitTypeId: "",
      serialNumber: "",
      assetTag: "",
      purchaseDate: "",
    },
  });
  const errors = formState.errors;

  const onSubmit = handleSubmit((values) =>
    startTransition(async () => {
      const result = await createKitAction(values);
      if (!result.ok) {
        for (const [field, messages] of Object.entries(result.error.fieldErrors ?? {})) {
          if (messages?.[0]) setError(field as FieldPath<CreateKitFormValues>, { message: messages[0] });
        }
        toast.error(result.error.code === "CONFLICT" ? "That serial number or asset tag is already registered." : result.error.message);
        return;
      }
      toast.success(`Kit ${values.serialNumber.toUpperCase()} registered`);
      // Keep branch & type for fast data entry of a batch of kits.
      reset({ ...getValues(), serialNumber: "", assetTag: "" });
    }),
  );

  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-4">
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
      <Field label="Kit type" htmlFor="kitTypeId" error={errors.kitTypeId?.message}>
        <NativeSelect {...fieldA11y("kitTypeId", errors.kitTypeId?.message)} {...register("kitTypeId")}>
          <option value="">Select type</option>
          {kitTypes.map((k) => (
            <option key={k.id} value={k.id}>
              {k.name}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <Field label="Serial number" htmlFor="serialNumber" error={errors.serialNumber?.message}>
        <Input autoComplete="off" {...fieldA11y("serialNumber", errors.serialNumber?.message)} {...register("serialNumber")} />
      </Field>
      <Field label="Asset tag" htmlFor="assetTag" hint="Optional printed label">
        <Input autoComplete="off" {...fieldA11y("assetTag")} {...register("assetTag")} />
      </Field>
      <div className="grid grid-cols-2 gap-4">
        <Field label="Purchased" htmlFor="purchaseDate">
          <Input type="date" {...fieldA11y("purchaseDate")} {...register("purchaseDate")} />
        </Field>
        <Field label="Cost (IDR)" htmlFor="purchaseCost" error={errors.purchaseCost?.message}>
          <Input type="number" min={0} step={1000} {...fieldA11y("purchaseCost", errors.purchaseCost?.message)} {...register("purchaseCost", { setValueAs: toNumber })} />
        </Field>
      </div>
      <Button type="submit" disabled={pending}>
        {pending ? <Loader2 className="animate-spin" /> : <PackagePlus />} Register kit
      </Button>
    </form>
  );
}
