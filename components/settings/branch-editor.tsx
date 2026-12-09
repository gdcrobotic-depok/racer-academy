"use client";

import { useState, useTransition } from "react";
import { useForm, type FieldPath } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2, Pencil, Plus } from "lucide-react";
import { toast } from "sonner";
import { saveBranchAction } from "@/lib/actions/settings.actions";
import { TIMEZONES } from "@/lib/constants/settings";
import { branchSchema, type BranchFormValues, type BranchInput } from "@/lib/validations/settings";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, fieldA11y } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";

interface BranchRow {
  id: string;
  code: string;
  name: string;
  city: string;
  address: string;
  phone: string;
  email: string;
  timezone: string;
  isActive: boolean;
  stats: string;
}

export function BranchEditor({ branches }: { branches: BranchRow[] }) {
  const [editing, setEditing] = useState<string | "new" | null>(branches.length === 0 ? "new" : null);

  return (
    <div className="grid max-w-4xl gap-4">
      {editing === "new" ? (
        <BranchForm onDone={() => setEditing(null)} />
      ) : (
        <Button className="justify-self-start" onClick={() => setEditing("new")}>
          <Plus /> New branch
        </Button>
      )}
      {branches.map((b) =>
        editing === b.id ? (
          <BranchForm key={b.id} branch={b} onDone={() => setEditing(null)} />
        ) : (
          <Card key={b.id} className={b.isActive ? "py-4" : "py-4 opacity-60"}>
            <CardContent className="flex flex-wrap items-start justify-between gap-3 px-4">
              <div className="grid gap-0.5 text-sm">
                <p className="flex items-center gap-2 font-semibold">
                  <span className="font-mono">{b.code}</span> {b.name}
                  {!b.isActive ? <Badge variant="outline">Inactive</Badge> : null}
                </p>
                <p className="text-muted-foreground">
                  {[b.address, b.city].filter(Boolean).join(", ") || "No address"} · {b.timezone}
                </p>
                <p className="text-muted-foreground">{[b.phone, b.email].filter(Boolean).join(" · ") || "No contact details"}</p>
                <p className="text-xs text-muted-foreground">{b.stats}</p>
              </div>
              <Button size="sm" variant="outline" onClick={() => setEditing(b.id)}>
                <Pencil /> Edit
              </Button>
            </CardContent>
          </Card>
        ),
      )}
    </div>
  );
}

function BranchForm({ branch, onDone }: { branch?: BranchRow; onDone: () => void }) {
  const [pending, startTransition] = useTransition();
  const { register, handleSubmit, setError, formState } = useForm<BranchFormValues, unknown, BranchInput>({
    resolver: zodResolver(branchSchema),
    defaultValues: branch
      ? { branchId: branch.id, name: branch.name, city: branch.city, address: branch.address, phone: branch.phone, email: branch.email, timezone: branch.timezone, isActive: branch.isActive }
      : { code: "", name: "", city: "", address: "", phone: "", email: "", timezone: "Asia/Jakarta", isActive: true },
  });
  const errors = formState.errors;

  const onSubmit = handleSubmit((values) =>
    startTransition(async () => {
      const result = await saveBranchAction(values);
      if (!result.ok) {
        for (const [field, messages] of Object.entries(result.error.fieldErrors ?? {})) {
          if (messages?.[0]) setError(field as FieldPath<BranchFormValues>, { message: messages[0] });
        }
        toast.error(result.error.code === "CONFLICT" && !branch ? "That branch code is already used." : result.error.message);
        return;
      }
      toast.success(branch ? "Branch updated" : "Branch created");
      onDone();
    }),
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle>{branch ? `Edit ${branch.code}` : "New branch"}</CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} noValidate className="grid gap-4">
          <div className="grid gap-4 sm:grid-cols-[8rem_1fr_1fr]">
            {branch ? (
              <Field label="Code" htmlFor="code-ro">
                <Input id="code-ro" value={branch.code} disabled />
              </Field>
            ) : (
              <Field label="Code" htmlFor="code" error={errors.code?.message}>
                <Input placeholder="BDG" {...fieldA11y("code", errors.code?.message)} {...register("code")} />
              </Field>
            )}
            <Field label="Name" htmlFor="name" error={errors.name?.message}>
              <Input placeholder="Bandung Dago" {...fieldA11y("name", errors.name?.message)} {...register("name")} />
            </Field>
            <Field label="City" htmlFor="city">
              <Input {...fieldA11y("city")} {...register("city")} />
            </Field>
          </div>
          <Field label="Address" htmlFor="address" hint="Shown in trial confirmations and on invoices">
            <Input {...fieldA11y("address")} {...register("address")} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Phone" htmlFor="phone" error={errors.phone?.message}>
              <Input type="tel" {...fieldA11y("phone", errors.phone?.message)} {...register("phone")} />
            </Field>
            <Field label="Email" htmlFor="email" error={errors.email?.message}>
              <Input type="email" {...fieldA11y("email", errors.email?.message)} {...register("email")} />
            </Field>
            <Field label="Time zone" htmlFor="timezone">
              <NativeSelect {...fieldA11y("timezone")} {...register("timezone")}>
                {TIMEZONES.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="size-4 accent-[var(--primary)]" {...register("isActive")} /> Active (offered on the website and in forms)
          </label>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onDone}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? <Loader2 className="animate-spin" /> : null} Save
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
