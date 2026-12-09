"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useForm, type FieldPath } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowLeft, ArrowRight, Loader2, UserCheck } from "lucide-react";
import { toast } from "sonner";
import { convertLeadAction } from "@/lib/actions/conversion.actions";
import { GUARDIAN_RELATIONSHIP_LABEL, GUARDIAN_RELATIONSHIPS } from "@/lib/constants/operations";
import { cn } from "@/lib/utils/cn";
import { formatIDR } from "@/lib/utils/money";
import { convertLeadSchema, type ConvertLeadFormValues, type ConvertLeadInput } from "@/lib/validations/conversion";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, fieldA11y } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";

export interface BatchOption {
  id: string;
  courseId: string;
  label: string;
  detail: string;
  seatsLeft: number;
  defaultStartDate: string;
}

interface Props {
  lead: {
    id: string;
    parentName: string;
    parentPhone: string;
    parentEmail: string | null;
    childName: string;
    schoolName: string | null;
  };
  recommendedCourseId: string | null;
  existingGuardians: { id: string; label: string; children: string[] }[];
  batches: BatchOption[];
  /** Empty when the user cannot set up billing. */
  plans: { id: string; name: string; cycle: string; price: number; courseId: string | null }[];
}

const STEPS = [
  { title: "Guardian", fields: ["guardianMode", "existingGuardianId", "guardianName", "guardianPhone", "guardianEmail", "relationship"] },
  { title: "Student", fields: ["studentName", "nickname", "dateOfBirth", "schoolName", "gradeLevel", "medicalNotes", "photoConsent"] },
  { title: "Class", fields: ["batchId", "startDate", "planId", "discountPercent"] },
] as const satisfies readonly { title: string; fields: readonly FieldPath<ConvertLeadFormValues>[] }[];

export function ConvertLeadWizard({ lead, recommendedCourseId, existingGuardians, batches, plans }: Props) {
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [pending, startTransition] = useTransition();

  const recommendedBatch = batches.find((b) => b.courseId === recommendedCourseId && b.seatsLeft > 0);

  const { register, handleSubmit, watch, setValue, trigger, setError, formState } = useForm<
    ConvertLeadFormValues,
    unknown,
    ConvertLeadInput
  >({
    resolver: zodResolver(convertLeadSchema),
    defaultValues: {
      leadId: lead.id,
      guardianMode: existingGuardians.length > 0 ? "existing" : "new",
      existingGuardianId: existingGuardians.length === 1 ? existingGuardians[0]!.id : "",
      guardianName: lead.parentName,
      guardianPhone: lead.parentPhone,
      guardianEmail: lead.parentEmail ?? "",
      relationship: "MOTHER",
      studentName: lead.childName,
      nickname: "",
      dateOfBirth: "",
      schoolName: lead.schoolName ?? "",
      gradeLevel: "",
      medicalNotes: "",
      photoConsent: false,
      batchId: recommendedBatch?.id ?? "",
      startDate: recommendedBatch?.defaultStartDate ?? "",
      planId: "",
      discountPercent: 0,
    },
  });
  const errors = formState.errors;
  const mode = watch("guardianMode");
  const batchId = watch("batchId");
  const planId = watch("planId");
  const batchCourseId = batches.find((b) => b.id === batchId)?.courseId;
  const batchPlans = plans.filter((p) => !p.courseId || p.courseId === batchCourseId);

  const next = async () => {
    // Validate only this step; cross-field rules (superRefine) report on their own paths.
    if (await trigger([...STEPS[step]!.fields])) setStep((s) => s + 1);
  };

  const onSubmit = handleSubmit(
    (values) =>
      startTransition(async () => {
        const result = await convertLeadAction(values);
        if (!result.ok) {
          for (const [field, messages] of Object.entries(result.error.fieldErrors ?? {})) {
            if (messages?.[0]) setError(field as FieldPath<ConvertLeadFormValues>, { message: messages[0] });
          }
          toast.error(result.error.message);
          return;
        }
        toast.success(
          `Student ${result.data.studentCode} created${result.data.invoiceNumber ? ` · invoice ${result.data.invoiceNumber} sent` : ""}`,
        );
        router.push(`/students/${result.data.studentId}`);
      }),
    (invalid) => {
      // Jump back to the first step that has an error.
      const first = STEPS.findIndex((s) => s.fields.some((f) => f in invalid));
      if (first >= 0) setStep(first);
    },
  );

  return (
    <form onSubmit={onSubmit} noValidate>
      <ol className="mb-4 flex gap-2 text-sm">
        {STEPS.map((s, i) => (
          <li
            key={s.title}
            className={cn(
              "flex items-center gap-2 rounded-full border px-3 py-1",
              i === step ? "border-primary bg-accent font-medium text-accent-foreground" : "text-muted-foreground",
            )}
          >
            <span className="tabular-nums">{i + 1}</span> {s.title}
          </li>
        ))}
      </ol>

      <Card className="max-w-2xl">
        <CardHeader>
          <CardTitle>{STEPS[step]!.title}</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-5">
          {step === 0 && (
            <>
              {existingGuardians.length > 0 ? (
                <div className="grid gap-2 text-sm">
                  <p className="font-medium">A guardian with this phone already exists (sibling?)</p>
                  <label className="flex items-center gap-2">
                    <input type="radio" value="existing" {...register("guardianMode")} /> Link the existing guardian
                  </label>
                  <label className="flex items-center gap-2">
                    <input type="radio" value="new" {...register("guardianMode")} /> Create a new guardian
                  </label>
                </div>
              ) : null}

              {mode === "existing" ? (
                <Field label="Existing guardian" htmlFor="existingGuardianId" error={errors.existingGuardianId?.message}>
                  <NativeSelect {...fieldA11y("existingGuardianId", errors.existingGuardianId?.message)} {...register("existingGuardianId")}>
                    <option value="">Choose…</option>
                    {existingGuardians.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.label}
                        {g.children.length ? ` — parent of ${g.children.join(", ")}` : ""}
                      </option>
                    ))}
                  </NativeSelect>
                </Field>
              ) : (
                <>
                  <Field label="Full name" htmlFor="guardianName" error={errors.guardianName?.message}>
                    <Input {...fieldA11y("guardianName", errors.guardianName?.message)} {...register("guardianName")} />
                  </Field>
                  <div className="grid gap-5 sm:grid-cols-2">
                    <Field label="WhatsApp" htmlFor="guardianPhone" error={errors.guardianPhone?.message}>
                      <Input type="tel" {...fieldA11y("guardianPhone", errors.guardianPhone?.message)} {...register("guardianPhone")} />
                    </Field>
                    <Field label="Email" htmlFor="guardianEmail" error={errors.guardianEmail?.message} hint="Needed for portal access">
                      <Input type="email" {...fieldA11y("guardianEmail", errors.guardianEmail?.message)} {...register("guardianEmail")} />
                    </Field>
                  </div>
                </>
              )}

              <Field label="Relationship to the child" htmlFor="relationship">
                <NativeSelect {...fieldA11y("relationship")} {...register("relationship")}>
                  {GUARDIAN_RELATIONSHIPS.map((r) => (
                    <option key={r} value={r}>
                      {GUARDIAN_RELATIONSHIP_LABEL[r]}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
            </>
          )}

          {step === 1 && (
            <>
              <div className="grid gap-5 sm:grid-cols-[1fr_12rem]">
                <Field label="Full name" htmlFor="studentName" error={errors.studentName?.message}>
                  <Input {...fieldA11y("studentName", errors.studentName?.message)} {...register("studentName")} />
                </Field>
                <Field label="Nickname" htmlFor="nickname">
                  <Input {...fieldA11y("nickname")} {...register("nickname")} />
                </Field>
              </div>
              <div className="grid gap-5 sm:grid-cols-3">
                <Field label="Date of birth" htmlFor="dateOfBirth" error={errors.dateOfBirth?.message}>
                  <Input type="date" {...fieldA11y("dateOfBirth", errors.dateOfBirth?.message)} {...register("dateOfBirth")} />
                </Field>
                <Field label="School" htmlFor="schoolName">
                  <Input {...fieldA11y("schoolName")} {...register("schoolName")} />
                </Field>
                <Field label="Grade" htmlFor="gradeLevel">
                  <Input placeholder="e.g. SD 4" {...fieldA11y("gradeLevel")} {...register("gradeLevel")} />
                </Field>
              </div>
              <Field label="Medical / allergy notes" htmlFor="medicalNotes" hint="Visible to the teacher">
                <Textarea rows={2} {...fieldA11y("medicalNotes")} {...register("medicalNotes")} />
              </Field>
              <label className="flex items-start gap-3 text-sm">
                <input type="checkbox" className="mt-1 size-4 accent-[var(--primary)]" {...register("photoConsent")} />
                Parent consents to photos/videos of the child being used in class reports and RACER social media.
              </label>
            </>
          )}

          {step === 2 && (
            <>
              <Field
                label="Class batch"
                htmlFor="batchId"
                error={errors.batchId?.message}
                hint="Optional — you can enrol later from the class page"
              >
                <NativeSelect
                  {...fieldA11y("batchId", errors.batchId?.message)}
                  {...register("batchId", {
                    onChange: (e) => {
                      const b = batches.find((x) => x.id === e.target.value);
                      if (b) setValue("startDate", b.defaultStartDate);
                    },
                  })}
                >
                  <option value="">Don&apos;t enrol yet</option>
                  {batches.map((b) => (
                    <option key={b.id} value={b.id} disabled={b.seatsLeft <= 0}>
                      {b.label} — {b.seatsLeft > 0 ? `${b.seatsLeft} seats left` : "full"}
                      {b.courseId === recommendedCourseId ? " ★ recommended" : ""}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
              {batchId ? (
                <>
                  <p className="-mt-3 text-sm text-muted-foreground">{batches.find((b) => b.id === batchId)?.detail}</p>
                  <Field label="First class date" htmlFor="startDate" error={errors.startDate?.message}>
                    <Input type="date" className="sm:w-56" {...fieldA11y("startDate", errors.startDate?.message)} {...register("startDate")} />
                  </Field>
                </>
              ) : null}
              {batchId && plans.length > 0 ? (
                <div className="grid gap-5 rounded-lg border p-4 sm:grid-cols-[1fr_8rem]">
                  <Field label="Billing plan" htmlFor="planId" error={errors.planId?.message} hint="Optional — sends the first invoice now">
                    <NativeSelect {...fieldA11y("planId", errors.planId?.message)} {...register("planId")}>
                      <option value="">Set up billing later</option>
                      {batchPlans.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} · {formatIDR(p.price)}
                        </option>
                      ))}
                    </NativeSelect>
                  </Field>
                  {planId ? (
                    <Field label="Discount %" htmlFor="discountPercent" error={errors.discountPercent?.message}>
                      <Input
                        type="number"
                        min={0}
                        max={100}
                        {...fieldA11y("discountPercent", errors.discountPercent?.message)}
                        {...register("discountPercent", { setValueAs: (v) => (v === "" ? undefined : Number(v)) })}
                      />
                    </Field>
                  ) : null}
                </div>
              ) : (
                <p className="rounded-md bg-muted/60 p-3 text-sm text-muted-foreground">
                  Billing can be set up later from the student&apos;s page.
                </p>
              )}
            </>
          )}
        </CardContent>
        <CardFooter className="justify-between">
          <Button type="button" variant="ghost" disabled={step === 0} onClick={() => setStep((s) => s - 1)}>
            <ArrowLeft /> Back
          </Button>
          {step < STEPS.length - 1 ? (
            <Button type="button" onClick={next}>
              Next <ArrowRight />
            </Button>
          ) : (
            <Button type="submit" disabled={pending}>
              {pending ? <Loader2 className="animate-spin" /> : <UserCheck />} Create student
            </Button>
          )}
        </CardFooter>
      </Card>
    </form>
  );
}
