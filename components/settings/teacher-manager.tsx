"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { KeyRound, Loader2, Pencil, Plus } from "lucide-react";
import { useForm, type FieldPath } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { resetTeacherPinAction, saveTeacherAction } from "@/lib/actions/settings.actions";
import { COURSE_TRACK_LABEL, COURSE_TRACKS } from "@/lib/constants/settings";
import { formatIDR } from "@/lib/utils/money";
import { teacherSchema, type TeacherFormValues, type TeacherInput } from "@/lib/validations/settings";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, fieldA11y } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";

interface TeacherRow {
  id: string;
  userId: string;
  name: string;
  email: string | null;
  userActive: boolean;
  employeeCode: string;
  maxStudentsPerSlot: number;
  specialties: string[];
  hourlyRate: number | null;
  isActive: boolean;
  hasPin: boolean;
  pinLocked: boolean;
  availabilityCount: number;
  branchIds: string[];
  branchCodes: string[];
}

interface Props {
  teachers: TeacherRow[];
  candidates: { id: string; label: string }[];
  branches: { id: string; name: string; code: string }[];
  nextCode: string;
}

const num = (v: unknown) => (v === "" || v === null || v === undefined ? undefined : Number(v));

export function TeacherManager({ teachers, candidates, branches, nextCode }: Props) {
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const [pending, startTransition] = useTransition();

  return (
    <div className="grid max-w-4xl gap-4">
      {editing === "new" ? (
        <TeacherForm candidates={candidates} branches={branches} nextCode={nextCode} onDone={() => setEditing(null)} />
      ) : (
        <Button className="justify-self-start" onClick={() => setEditing("new")} disabled={candidates.length === 0}>
          <Plus /> {candidates.length ? "Add teacher profile" : "Invite the person first (Users & roles)"}
        </Button>
      )}

      {teachers.map((t) =>
        editing === t.id ? (
          <TeacherForm key={t.id} teacher={t} candidates={[]} branches={branches} nextCode={t.employeeCode} onDone={() => setEditing(null)} />
        ) : (
          <Card key={t.id} className={t.isActive ? "py-4" : "py-4 opacity-60"}>
            <CardContent className="flex flex-wrap items-start justify-between gap-3 px-4 text-sm">
              <div className="grid gap-1">
                <p className="flex flex-wrap items-center gap-2 font-semibold">
                  <span className="font-mono">{t.employeeCode}</span> {t.name}
                  {!t.isActive ? <Badge variant="outline">Inactive</Badge> : null}
                  {!t.userActive ? <Badge variant="destructive">Account disabled</Badge> : null}
                </p>
                <p className="text-muted-foreground">
                  {t.branchCodes.join(", ") || "No branch"} · max {t.maxStudentsPerSlot}/slot
                  {t.hourlyRate !== null ? ` · ${formatIDR(t.hourlyRate)}/h` : ""}
                </p>
                <p className="flex flex-wrap gap-1">
                  {t.specialties.map((s) => (
                    <Badge key={s} variant="secondary">
                      {COURSE_TRACK_LABEL[s as keyof typeof COURSE_TRACK_LABEL] ?? s}
                    </Badge>
                  ))}
                </p>
                <p className="text-xs text-muted-foreground">
                  Kiosk PIN: {t.pinLocked ? "locked (too many tries)" : t.hasPin ? "set" : "not set"} ·{" "}
                  <Link href={`/settings/availability?teacher=${t.id}`} className="text-primary hover:underline">
                    {t.availabilityCount ? `${t.availabilityCount} weekly time(s)` : "set availability"}
                  </Link>
                </p>
              </div>
              <div className="flex gap-1">
                {t.hasPin || t.pinLocked ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={pending}
                    onClick={() =>
                      startTransition(async () => {
                        if (!window.confirm(`Reset ${t.name}'s kiosk PIN? They must set a new one on /teach/pin.`)) return;
                        const r = await resetTeacherPinAction({ teacherId: t.id });
                        if (r.ok) toast.success("PIN reset");
                        else toast.error(r.error.message);
                      })
                    }
                  >
                    <KeyRound /> Reset PIN
                  </Button>
                ) : null}
                <Button size="sm" variant="outline" onClick={() => setEditing(t.id)}>
                  <Pencil /> Edit
                </Button>
              </div>
            </CardContent>
          </Card>
        ),
      )}
    </div>
  );
}

function TeacherForm({
  teacher,
  candidates,
  branches,
  nextCode,
  onDone,
}: {
  teacher?: TeacherRow;
  candidates: { id: string; label: string }[];
  branches: { id: string; name: string; code: string }[];
  nextCode: string;
  onDone: () => void;
}) {
  const [pending, startTransition] = useTransition();
  const { register, handleSubmit, setError, formState } = useForm<TeacherFormValues, unknown, TeacherInput>({
    resolver: zodResolver(teacherSchema),
    defaultValues: teacher
      ? {
          teacherId: teacher.id,
          userId: teacher.userId,
          employeeCode: teacher.employeeCode,
          maxStudentsPerSlot: teacher.maxStudentsPerSlot,
          specialties: teacher.specialties as TeacherFormValues["specialties"],
          hourlyRate: teacher.hourlyRate ?? undefined,
          branchIds: teacher.branchIds,
          isActive: teacher.isActive,
        }
      : { userId: "", employeeCode: nextCode, maxStudentsPerSlot: 8, specialties: [], branchIds: branches[0] ? [branches[0].id] : [], isActive: true },
  });
  const errors = formState.errors;

  const onSubmit = handleSubmit((values) =>
    startTransition(async () => {
      const result = await saveTeacherAction(values);
      if (!result.ok) {
        for (const [field, messages] of Object.entries(result.error.fieldErrors ?? {})) {
          if (messages?.[0]) setError(field as FieldPath<TeacherFormValues>, { message: messages[0] });
        }
        toast.error(result.error.code === "CONFLICT" && result.error.message.includes("already exists") ? "That employee code is already used." : result.error.message);
        return;
      }
      toast.success(teacher ? "Teacher updated" : "Teacher profile created");
      onDone();
    }),
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle>{teacher ? `Edit ${teacher.name}` : "New teacher profile"}</CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} noValidate className="grid gap-4">
          {teacher ? (
            <input type="hidden" {...register("userId")} />
          ) : (
            <Field label="Person" htmlFor="userId" error={errors.userId?.message} hint="Invite them under Users & roles first">
              <NativeSelect {...fieldA11y("userId", errors.userId?.message)} {...register("userId")}>
                <option value="">Choose…</option>
                {candidates.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          )}
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Employee code" htmlFor="employeeCode" error={errors.employeeCode?.message}>
              <Input {...fieldA11y("employeeCode", errors.employeeCode?.message)} {...register("employeeCode")} />
            </Field>
            <Field label="Max students / trial slot" htmlFor="maxStudentsPerSlot" error={errors.maxStudentsPerSlot?.message}>
              <Input type="number" min={1} max={30} {...fieldA11y("maxStudentsPerSlot")} {...register("maxStudentsPerSlot", { setValueAs: num })} />
            </Field>
            <Field label="Hourly rate (IDR)" htmlFor="hourlyRate" hint="Optional, for payroll">
              <Input type="number" min={0} step={5000} {...fieldA11y("hourlyRate")} {...register("hourlyRate", { setValueAs: num })} />
            </Field>
          </div>
          <fieldset className="grid gap-2">
            <legend className="mb-1 text-sm font-medium">Teaches at</legend>
            <div className="flex flex-wrap gap-3">
              {branches.map((b) => (
                <label key={b.id} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" value={b.id} className="size-4 accent-[var(--primary)]" {...register("branchIds")} />
                  {b.name}
                </label>
              ))}
            </div>
            {errors.branchIds?.message ? <p className="text-sm text-destructive">{errors.branchIds.message}</p> : null}
          </fieldset>
          <fieldset className="grid gap-2">
            <legend className="mb-1 text-sm font-medium">Specialties</legend>
            <div className="flex flex-wrap gap-3">
              {COURSE_TRACKS.map((s) => (
                <label key={s} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" value={s} className="size-4 accent-[var(--primary)]" {...register("specialties")} />
                  {COURSE_TRACK_LABEL[s]}
                </label>
              ))}
            </div>
          </fieldset>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="size-4 accent-[var(--primary)]" {...register("isActive")} /> Active (can be scheduled)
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
