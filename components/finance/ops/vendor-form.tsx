"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { useForm, type FieldPath } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { saveVendorAction } from "@/lib/actions/finance-ops.actions";
import { vendorSchema, type VendorFormValues, type VendorInput } from "@/lib/validations/finance-ops";
import { Button } from "@/components/ui/button";
import { Field, fieldA11y } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";

const num = (v: unknown) => (v === "" || v === null || v === undefined ? undefined : Number(v));

export function VendorForm({
  vendor,
  accounts,
  onDone,
}: {
  vendor?: VendorFormValues;
  accounts: { id: string; label: string }[];
  onDone?: () => void;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const { register, handleSubmit, setError, reset, formState } = useForm<VendorFormValues, unknown, VendorInput>({
    resolver: zodResolver(vendorSchema),
    defaultValues: vendor ?? {
      code: "",
      name: "",
      taxId: "",
      email: "",
      phone: "",
      address: "",
      bankName: "",
      bankAccountNo: "",
      bankAccountName: "",
      paymentTermDays: 30,
      defaultAccountId: "",
      isActive: true,
    },
  });
  const errors = formState.errors;

  const onSubmit = handleSubmit((values) =>
    startTransition(async () => {
      const result = await saveVendorAction(values);
      if (!result.ok) {
        for (const [field, messages] of Object.entries(result.error.fieldErrors ?? {})) {
          if (messages?.[0]) setError(field as FieldPath<VendorFormValues>, { message: messages[0] });
        }
        toast.error(result.error.message);
        return;
      }
      toast.success(vendor ? "Vendor updated" : "Vendor added");
      if (!vendor) reset();
      router.refresh();
      onDone?.();
    }),
  );

  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-3">
      <div className="grid grid-cols-[8rem_1fr] gap-3">
        <Field label="Code" htmlFor="v-code" error={errors.code?.message}>
          <Input placeholder="V-PLN" {...fieldA11y("v-code", errors.code?.message)} {...register("code")} />
        </Field>
        <Field label="Name" htmlFor="v-name" error={errors.name?.message}>
          <Input placeholder="PLN UP3 Depok" {...fieldA11y("v-name", errors.name?.message)} {...register("name")} />
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="NPWP" htmlFor="v-tax">
          <Input {...fieldA11y("v-tax")} {...register("taxId")} />
        </Field>
        <Field label="Payment terms (days)" htmlFor="v-terms" error={errors.paymentTermDays?.message}>
          <Input type="number" min={0} max={365} {...fieldA11y("v-terms", errors.paymentTermDays?.message)} {...register("paymentTermDays", { setValueAs: num })} />
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Phone" htmlFor="v-phone">
          <Input type="tel" {...fieldA11y("v-phone")} {...register("phone")} />
        </Field>
        <Field label="Email" htmlFor="v-email" error={errors.email?.message}>
          <Input type="email" {...fieldA11y("v-email", errors.email?.message)} {...register("email")} />
        </Field>
      </div>
      <Field label="Address" htmlFor="v-address">
        <Input {...fieldA11y("v-address")} {...register("address")} />
      </Field>
      <div className="grid grid-cols-3 gap-3">
        <Field label="Bank" htmlFor="v-bank">
          <Input placeholder="BCA" {...fieldA11y("v-bank")} {...register("bankName")} />
        </Field>
        <Field label="Account no." htmlFor="v-accno">
          <Input {...fieldA11y("v-accno")} {...register("bankAccountNo")} />
        </Field>
        <Field label="Account name" htmlFor="v-accname">
          <Input {...fieldA11y("v-accname")} {...register("bankAccountName")} />
        </Field>
      </div>
      <Field label="Usual expense account" htmlFor="v-account" hint="Pre-filled on new bills">
        <NativeSelect {...fieldA11y("v-account")} {...register("defaultAccountId")}>
          <option value="">—</option>
          {accounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.label}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" className="size-4 accent-[var(--primary)]" {...register("isActive")} /> Active
      </label>
      <div className="flex justify-end gap-2">
        {onDone ? (
          <Button type="button" variant="ghost" onClick={onDone}>
            Cancel
          </Button>
        ) : null}
        <Button type="submit" disabled={pending}>
          {pending ? <Loader2 className="animate-spin" /> : null} {vendor ? "Save vendor" : "Add vendor"}
        </Button>
      </div>
    </form>
  );
}
