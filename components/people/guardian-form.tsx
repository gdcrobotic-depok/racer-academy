"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { useForm, type FieldPath } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { saveGuardianAction } from "@/lib/actions/people.actions";
import { guardianSchema, type GuardianFormValues, type GuardianInput } from "@/lib/validations/people";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, fieldA11y } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";

export function GuardianForm({
  branches,
  guardian,
  hasPortal,
}: {
  branches: { id: string; name: string }[];
  /** Present = edit. */
  guardian?: GuardianFormValues;
  hasPortal?: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const { register, handleSubmit, setError, formState } = useForm<GuardianFormValues, unknown, GuardianInput>({
    resolver: zodResolver(guardianSchema),
    defaultValues: guardian ?? {
      branchId: branches[0]?.id ?? "",
      fullName: "",
      phone: "",
      email: "",
      address: "",
      whatsappOptIn: true,
      emailOptIn: true,
    },
  });
  const errors = formState.errors;

  const onSubmit = handleSubmit((values) =>
    startTransition(async () => {
      const result = await saveGuardianAction(values);
      if (!result.ok) {
        for (const [field, messages] of Object.entries(result.error.fieldErrors ?? {})) {
          if (messages?.[0]) setError(field as FieldPath<GuardianFormValues>, { message: messages[0] });
        }
        toast.error(result.error.message);
        return;
      }
      toast.success(guardian ? "Parent updated" : "Parent added");
      if (guardian) router.refresh();
      else router.push(`/parents/${result.data.id}`);
    }),
  );

  return (
    <form onSubmit={onSubmit} noValidate>
      <Card>
        <CardHeader>
          <CardTitle>{guardian ? "Parent details" : "New parent"}</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4">
          {!guardian && branches.length > 1 ? (
            <Field label="Branch" htmlFor="branchId" error={errors.branchId?.message}>
              <NativeSelect {...fieldA11y("branchId", errors.branchId?.message)} {...register("branchId")}>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          ) : null}
          <Field label="Full name" htmlFor="fullName" error={errors.fullName?.message}>
            <Input {...fieldA11y("fullName", errors.fullName?.message)} {...register("fullName")} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="WhatsApp number" htmlFor="phone" error={errors.phone?.message}>
              <Input type="tel" placeholder="0812…" {...fieldA11y("phone", errors.phone?.message)} {...register("phone")} />
            </Field>
            <Field
              label="Email"
              htmlFor="email"
              error={errors.email?.message}
              hint={hasPortal ? "Used to sign in to the parent portal" : "Optional · needed for the parent portal"}
            >
              <Input type="email" readOnly={hasPortal} {...fieldA11y("email", errors.email?.message)} {...register("email")} />
            </Field>
          </div>
          <Field label="Address" htmlFor="address" hint="Optional">
            <Textarea rows={2} {...fieldA11y("address")} {...register("address")} />
          </Field>
          <div className="grid gap-2 text-sm">
            <label className="flex items-center gap-2">
              <input type="checkbox" className="size-4 accent-[var(--primary)]" {...register("whatsappOptIn")} /> Send WhatsApp messages (reminders,
              invoices, absence notices)
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" className="size-4 accent-[var(--primary)]" {...register("emailOptIn")} /> Send emails
            </label>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => router.back()}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? <Loader2 className="animate-spin" /> : null} Save
            </Button>
          </div>
        </CardContent>
      </Card>
    </form>
  );
}
