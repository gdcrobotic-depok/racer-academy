"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useForm, type FieldPath, type UseFormRegister, type FieldErrors } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { createStudentAction, updateStudentAction } from "@/lib/actions/people.actions";
import { GUARDIAN_RELATIONSHIP_LABEL, GUARDIAN_RELATIONSHIPS } from "@/lib/constants/operations";
import {
  createStudentSchema,
  updateStudentSchema,
  type CreateStudentFormValues,
  type CreateStudentInput,
  type UpdateStudentFormValues,
  type UpdateStudentInput,
} from "@/lib/validations/people";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, fieldA11y } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { GuardianPicker, type PickedGuardian } from "./guardian-picker";

type StudentFieldValues = Pick<
  CreateStudentFormValues,
  "fullName" | "nickname" | "dateOfBirth" | "schoolName" | "gradeLevel" | "medicalNotes" | "notes" | "photoConsent"
>;

/** Fields shared by "new student" and "edit student". */
function StudentFields({ register, errors }: { register: UseFormRegister<StudentFieldValues>; errors: FieldErrors<StudentFieldValues> }) {
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-[1fr_12rem]">
        <Field label="Full name" htmlFor="fullName" error={errors.fullName?.message}>
          <Input {...fieldA11y("fullName", errors.fullName?.message)} {...register("fullName")} />
        </Field>
        <Field label="Nickname" htmlFor="nickname" hint="Optional">
          <Input {...fieldA11y("nickname")} {...register("nickname")} />
        </Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Date of birth" htmlFor="dateOfBirth" error={errors.dateOfBirth?.message}>
          <Input type="date" {...fieldA11y("dateOfBirth", errors.dateOfBirth?.message)} {...register("dateOfBirth")} />
        </Field>
        <Field label="School" htmlFor="schoolName" hint="Optional">
          <Input {...fieldA11y("schoolName")} {...register("schoolName")} />
        </Field>
        <Field label="Grade" htmlFor="gradeLevel" hint="e.g. SD 4">
          <Input {...fieldA11y("gradeLevel")} {...register("gradeLevel")} />
        </Field>
      </div>
      <Field label="Medical notes / allergies" htmlFor="medicalNotes" hint="Visible to the student's teachers">
        <Textarea rows={2} {...fieldA11y("medicalNotes")} {...register("medicalNotes")} />
      </Field>
      <Field label="Internal notes" htmlFor="notes" hint="Office only">
        <Textarea rows={2} {...fieldA11y("notes")} {...register("notes")} />
      </Field>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" className="size-4 accent-[var(--primary)]" {...register("photoConsent")} /> Parent agrees to photos / videos for
        RACER's social media
      </label>
    </>
  );
}

function applyFieldErrors<T extends Record<string, unknown>>(
  fieldErrors: Record<string, string[] | undefined> | undefined,
  setError: (name: FieldPath<T>, error: { message: string }) => void,
) {
  for (const [field, messages] of Object.entries(fieldErrors ?? {})) {
    if (messages?.[0]) setError(field as FieldPath<T>, { message: messages[0] });
  }
}

// ── New student ─────────────────────────────────────────────────────────────────

export function NewStudentForm({ branches, defaultBranchId }: { branches: { id: string; name: string }[]; defaultBranchId: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [picked, setPicked] = useState<PickedGuardian | null>(null);
  const { register, handleSubmit, setValue, watch, setError, formState } = useForm<CreateStudentFormValues, unknown, CreateStudentInput>({
    resolver: zodResolver(createStudentSchema),
    defaultValues: {
      branchId: defaultBranchId,
      fullName: "",
      nickname: "",
      dateOfBirth: "",
      schoolName: "",
      gradeLevel: "",
      medicalNotes: "",
      notes: "",
      photoConsent: false,
      guardianMode: "new",
      existingGuardianId: "",
      guardianName: "",
      guardianPhone: "",
      guardianEmail: "",
      relationship: "MOTHER",
    },
  });
  const errors = formState.errors;
  const mode = watch("guardianMode");
  const branchId = watch("branchId");

  const onSubmit = handleSubmit((values) =>
    startTransition(async () => {
      const result = await createStudentAction(values);
      if (!result.ok) {
        applyFieldErrors<CreateStudentFormValues>(result.error.fieldErrors, setError);
        toast.error(result.error.message);
        return;
      }
      toast.success(`Student ${result.data.studentCode} created`);
      router.push(`/students/${result.data.id}`);
    }),
  );

  return (
    <form onSubmit={onSubmit} noValidate className="grid max-w-3xl gap-6">
      <Card>
        <CardHeader>
          <CardTitle>Student</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4">
          {branches.length > 1 ? (
            <Field label="Branch" htmlFor="branchId" error={errors.branchId?.message} hint="The student code is numbered per branch">
              <NativeSelect
                {...fieldA11y("branchId", errors.branchId?.message)}
                {...register("branchId", {
                  onChange: () => {
                    setPicked(null);
                    setValue("existingGuardianId", "");
                  },
                })}
              >
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          ) : null}
          <StudentFields register={register as unknown as UseFormRegister<StudentFieldValues>} errors={errors} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Parent</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4">
          <div className="flex flex-wrap gap-4 text-sm" role="radiogroup" aria-label="Parent">
            <label className="flex items-center gap-2">
              <input type="radio" value="new" className="accent-[var(--primary)]" {...register("guardianMode")} /> New parent
            </label>
            <label className="flex items-center gap-2">
              <input type="radio" value="existing" className="accent-[var(--primary)]" {...register("guardianMode")} /> Existing parent (sibling)
            </label>
          </div>

          {mode === "existing" ? (
            <Field label="Find the parent" htmlFor="existingGuardianId" error={errors.existingGuardianId?.message}>
              <GuardianPicker
                branchId={branchId}
                selected={picked}
                invalid={Boolean(errors.existingGuardianId)}
                onSelect={(g) => {
                  setPicked(g);
                  setValue("existingGuardianId", g?.id ?? "", { shouldValidate: Boolean(g) });
                }}
              />
            </Field>
          ) : (
            <>
              <Field label="Parent's full name" htmlFor="guardianName" error={errors.guardianName?.message}>
                <Input {...fieldA11y("guardianName", errors.guardianName?.message)} {...register("guardianName")} />
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="WhatsApp number" htmlFor="guardianPhone" error={errors.guardianPhone?.message} hint="Reminders and invoices are sent here">
                  <Input type="tel" placeholder="0812…" {...fieldA11y("guardianPhone", errors.guardianPhone?.message)} {...register("guardianPhone")} />
                </Field>
                <Field label="Email" htmlFor="guardianEmail" error={errors.guardianEmail?.message} hint="Optional · needed for the parent portal">
                  <Input type="email" {...fieldA11y("guardianEmail", errors.guardianEmail?.message)} {...register("guardianEmail")} />
                </Field>
              </div>
            </>
          )}

          <Field label="Relationship to the student" htmlFor="relationship">
            <NativeSelect {...fieldA11y("relationship")} {...register("relationship")}>
              {GUARDIAN_RELATIONSHIPS.map((r) => (
                <option key={r} value={r}>
                  {GUARDIAN_RELATIONSHIP_LABEL[r]}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <p className="text-xs text-muted-foreground">This parent becomes the primary contact and billing contact. You can add more parents afterwards.</p>
        </CardContent>
      </Card>

      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={() => router.back()}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending}>
          {pending ? <Loader2 className="animate-spin" /> : null} Create student
        </Button>
      </div>
    </form>
  );
}

// ── Edit student ────────────────────────────────────────────────────────────────

export function EditStudentForm({ student }: { student: UpdateStudentFormValues & { studentCode: string } }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const { studentCode, ...defaults } = student;
  const { register, handleSubmit, setError, formState } = useForm<UpdateStudentFormValues, unknown, UpdateStudentInput>({
    resolver: zodResolver(updateStudentSchema),
    defaultValues: defaults,
  });
  const errors = formState.errors;

  const onSubmit = handleSubmit((values) =>
    startTransition(async () => {
      const result = await updateStudentAction(values);
      if (!result.ok) {
        applyFieldErrors<UpdateStudentFormValues>(result.error.fieldErrors, setError);
        toast.error(result.error.message);
        return;
      }
      toast.success("Student updated");
      router.push(`/students/${student.studentId}`);
      router.refresh();
    }),
  );

  return (
    <form onSubmit={onSubmit} noValidate>
      <Card>
        <CardHeader>
          <CardTitle>
            Student <span className="font-mono text-sm text-muted-foreground">{studentCode}</span>
          </CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4">
          <StudentFields register={register as unknown as UseFormRegister<StudentFieldValues>} errors={errors} />
          <Field label="Status" htmlFor="status" error={errors.status?.message} hint="Inactive / graduated students drop out of class lists; their history is kept">
            <NativeSelect {...fieldA11y("status", errors.status?.message)} {...register("status")}>
              <option value="ACTIVE">Active</option>
              <option value="INACTIVE">Inactive</option>
              <option value="GRADUATED">Graduated</option>
            </NativeSelect>
          </Field>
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
