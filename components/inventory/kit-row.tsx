"use client";

import { useState, useTransition } from "react";
import { useForm, type FieldPath } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2, Pencil, Save, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { removeKitAction, updateKitAction } from "@/lib/actions/kit.actions";
import { KIT_STATUS_LABEL } from "@/lib/constants/operations";
import {
  KIT_CONDITIONS,
  KIT_EDITABLE_STATUSES,
  updateKitSchema,
  type UpdateKitFormValues,
  type UpdateKitInput,
} from "@/lib/validations/kit";
import { Badge, type BadgeVariant } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, fieldA11y } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { TableCell, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";

export interface KitRowData {
  id: string;
  serialNumber: string;
  assetTag: string | null;
  status: string;
  condition: string;
  /** YYYY-MM-DD or null. */
  purchaseDate: string | null;
  purchaseCost: number | null;
  notes: string | null;
  branchId: string;
  kitTypeId: string;
  branchCode: string;
  kitTypeName: string;
  holder: string | null;
}

interface Option {
  id: string;
  name: string;
}

const STATUS_TONE: Record<string, BadgeVariant> = {
  AVAILABLE: "success",
  ASSIGNED: "info",
  MAINTENANCE: "warning",
  RETIRED: "outline",
  LOST: "destructive",
};

const toNumber = (v: unknown) => (v === "" || v === null || v === undefined ? undefined : Number(v));

export function KitRow({ kit, branches, kitTypes }: { kit: KitRowData; branches: Option[]; kitTypes: Option[] }) {
  const [editing, setEditing] = useState(false);
  const [removing, startRemove] = useTransition();
  const isAssigned = kit.status === "ASSIGNED";

  const onRemove = () => {
    if (
      !window.confirm(
        `Remove kit ${kit.serialNumber}?\n\nA kit that was never used is deleted. A kit with history (assignments, trials, repairs or sales) is kept for the records and marked Retired.`,
      )
    ) {
      return;
    }
    startRemove(async () => {
      const result = await removeKitAction({ kitId: kit.id });
      if (!result.ok) {
        toast.error(result.error.message);
        return;
      }
      toast.success(
        result.data.outcome === "deleted"
          ? `Kit ${kit.serialNumber} deleted.`
          : `Kit ${kit.serialNumber} has history, so it was marked Retired instead of deleted.`,
      );
    });
  };

  return (
    <>
      <TableRow>
        <TableCell className="font-mono text-xs">
          {kit.serialNumber}
          {kit.assetTag ? <span className="block text-muted-foreground">{kit.assetTag}</span> : null}
        </TableCell>
        <TableCell>{kit.kitTypeName}</TableCell>
        <TableCell>{kit.branchCode}</TableCell>
        <TableCell>
          <Badge variant={STATUS_TONE[kit.status] ?? "outline"}>{KIT_STATUS_LABEL[kit.status]}</Badge>
          <span className="ml-2 text-xs text-muted-foreground capitalize">{kit.condition.toLowerCase()}</span>
        </TableCell>
        <TableCell>{kit.holder ?? "—"}</TableCell>
        <TableCell className="text-right whitespace-nowrap">
          <Button
            variant="ghost"
            size="icon"
            aria-label={editing ? "Close editor" : `Edit kit ${kit.serialNumber}`}
            aria-expanded={editing}
            onClick={() => setEditing((v) => !v)}
          >
            {editing ? <X /> : <Pencil />}
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label={`Remove kit ${kit.serialNumber}`}
            title={isAssigned ? "Return the kit before removing it" : undefined}
            disabled={removing || isAssigned || kit.status === "RETIRED"}
            onClick={onRemove}
          >
            {removing ? <Loader2 className="animate-spin" /> : <Trash2 />}
          </Button>
        </TableCell>
      </TableRow>
      {editing ? (
        <TableRow className="hover:bg-transparent">
          <TableCell colSpan={6} className="whitespace-normal">
            <EditKitForm kit={kit} branches={branches} kitTypes={kitTypes} onDone={() => setEditing(false)} />
          </TableCell>
        </TableRow>
      ) : null}
    </>
  );
}

function EditKitForm({
  kit,
  branches,
  kitTypes,
  onDone,
}: {
  kit: KitRowData;
  branches: Option[];
  kitTypes: Option[];
  onDone: () => void;
}) {
  const [pending, startTransition] = useTransition();
  const isAssigned = kit.status === "ASSIGNED";
  const p = `kit-${kit.id}`;

  // Keep the current branch/type selectable even if it was deactivated since.
  const branchOptions = branches.some((b) => b.id === kit.branchId)
    ? branches
    : [...branches, { id: kit.branchId, name: kit.branchCode }];
  const typeOptions = kitTypes.some((t) => t.id === kit.kitTypeId)
    ? kitTypes
    : [...kitTypes, { id: kit.kitTypeId, name: kit.kitTypeName }];

  const { register, handleSubmit, setError, formState } = useForm<UpdateKitFormValues, unknown, UpdateKitInput>({
    resolver: zodResolver(updateKitSchema),
    defaultValues: {
      kitId: kit.id,
      branchId: kit.branchId,
      kitTypeId: kit.kitTypeId,
      serialNumber: kit.serialNumber,
      assetTag: kit.assetTag ?? "",
      purchaseDate: kit.purchaseDate ?? "",
      purchaseCost: kit.purchaseCost ?? undefined,
      status: isAssigned ? undefined : (kit.status as UpdateKitFormValues["status"]),
      condition: kit.condition as UpdateKitFormValues["condition"],
      notes: kit.notes ?? "",
    },
  });
  const errors = formState.errors;

  const onSubmit = handleSubmit((values) =>
    startTransition(async () => {
      const result = await updateKitAction(values);
      if (!result.ok) {
        for (const [field, messages] of Object.entries(result.error.fieldErrors ?? {})) {
          if (messages?.[0]) setError(field as FieldPath<UpdateKitFormValues>, { message: messages[0] });
        }
        const duplicate = result.error.code === "CONFLICT" && /unique|already exists|P2002/i.test(result.error.message);
        toast.error(duplicate ? "That serial number or asset tag is already registered." : result.error.message);
        return;
      }
      toast.success(`Kit ${values.serialNumber.toUpperCase()} updated.`);
      onDone();
    }),
  );

  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-4 rounded-md border bg-muted/30 p-3 text-sm">
      {isAssigned ? (
        <p className="text-muted-foreground">
          This kit is with {kit.holder ?? "a student"}: branch, type and status are locked until it is returned.
        </p>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="Serial number" htmlFor={`${p}-serialNumber`} error={errors.serialNumber?.message}>
          <Input
            autoComplete="off"
            {...fieldA11y(`${p}-serialNumber`, errors.serialNumber?.message)}
            {...register("serialNumber")}
          />
        </Field>
        <Field label="Asset tag" htmlFor={`${p}-assetTag`} error={errors.assetTag?.message}>
          <Input autoComplete="off" {...fieldA11y(`${p}-assetTag`, errors.assetTag?.message)} {...register("assetTag")} />
        </Field>
        {isAssigned ? null : (
          <>
            <Field label="Branch" htmlFor={`${p}-branchId`} error={errors.branchId?.message}>
              <NativeSelect {...fieldA11y(`${p}-branchId`, errors.branchId?.message)} {...register("branchId")}>
                {branchOptions.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field label="Kit type" htmlFor={`${p}-kitTypeId`} error={errors.kitTypeId?.message}>
              <NativeSelect {...fieldA11y(`${p}-kitTypeId`, errors.kitTypeId?.message)} {...register("kitTypeId")}>
                {typeOptions.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          </>
        )}
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {isAssigned ? null : (
          <Field label="Status" htmlFor={`${p}-status`} error={errors.status?.message}>
            <NativeSelect {...fieldA11y(`${p}-status`, errors.status?.message)} {...register("status")}>
              {KIT_EDITABLE_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {KIT_STATUS_LABEL[s]}
                </option>
              ))}
            </NativeSelect>
          </Field>
        )}
        <Field label="Condition" htmlFor={`${p}-condition`} error={errors.condition?.message}>
          <NativeSelect {...fieldA11y(`${p}-condition`, errors.condition?.message)} {...register("condition")}>
            {KIT_CONDITIONS.map((c) => (
              <option key={c} value={c}>
                {c.charAt(0) + c.slice(1).toLowerCase()}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label="Purchased" htmlFor={`${p}-purchaseDate`} error={errors.purchaseDate?.message}>
          <Input type="date" {...fieldA11y(`${p}-purchaseDate`, errors.purchaseDate?.message)} {...register("purchaseDate")} />
        </Field>
        <Field label="Cost (IDR)" htmlFor={`${p}-purchaseCost`} error={errors.purchaseCost?.message}>
          <Input
            type="number"
            min={0}
            step={1000}
            {...fieldA11y(`${p}-purchaseCost`, errors.purchaseCost?.message)}
            {...register("purchaseCost", { setValueAs: toNumber })}
          />
        </Field>
      </div>

      <Field label="Notes" htmlFor={`${p}-notes`} error={errors.notes?.message}>
        <Textarea rows={2} {...fieldA11y(`${p}-notes`, errors.notes?.message)} {...register("notes")} />
      </Field>

      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onDone} disabled={pending}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending}>
          {pending ? <Loader2 className="animate-spin" /> : <Save />}
          Save changes
        </Button>
      </div>
    </form>
  );
}
