"use client";

import { useCallback, useEffect, useTransition } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { submitLeadAction } from "@/lib/actions/public-trial.actions";
import { publicLeadSchema, type PublicLeadFormValues, type PublicLeadInput } from "@/lib/validations/lead";
import { Button } from "@/components/ui/button";
import { Field, fieldA11y } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Turnstile } from "./turnstile";

export interface BranchOption {
  id: string;
  name: string;
  city: string | null;
}

export interface CourseOption {
  id: string;
  name: string;
  minAge: number;
  maxAge: number;
}

interface Props {
  branches: BranchOption[];
  courses: CourseOption[];
  onSubmitted: (result: { bookingToken: string; alreadyBooked: boolean }) => void;
}

const TURNSTILE_SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;

export function LeadCaptureForm({ branches, courses, onSubmitted }: Props) {
  const [pending, startTransition] = useTransition();

  const form = useForm<PublicLeadFormValues, unknown, PublicLeadInput>({
    resolver: zodResolver(publicLeadSchema),
    defaultValues: {
      branchId: branches.length === 1 ? branches[0]!.id : "",
      parentName: "",
      parentPhone: "",
      parentEmail: "",
      childName: "",
      preferredCourseId: "",
      consent: false,
      website: "",
    },
  });
  const { register, handleSubmit, setValue, setError, watch, formState } = form;
  const errors = formState.errors;

  // Attribution: keep UTM parameters from the ad click.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    for (const [param, field] of [
      ["utm_source", "utmSource"],
      ["utm_medium", "utmMedium"],
      ["utm_campaign", "utmCampaign"],
    ] as const) {
      const value = params.get(param);
      if (value) setValue(field, value.slice(0, 100));
    }
  }, [setValue]);

  const onTurnstileToken = useCallback((token: string) => setValue("turnstileToken", token), [setValue]);

  const childAge = watch("childAge");
  const suitableCourses =
    typeof childAge === "number" && !Number.isNaN(childAge)
      ? courses.filter((c) => childAge >= c.minAge && childAge <= c.maxAge)
      : courses;

  const onSubmit = handleSubmit((values) => {
    startTransition(async () => {
      const result = await submitLeadAction(values);
      if (result.ok) {
        onSubmitted(result.data);
        return;
      }
      for (const [field, messages] of Object.entries(result.error.fieldErrors ?? {})) {
        if (messages?.[0]) setError(field as keyof PublicLeadFormValues, { message: messages[0] });
      }
      toast.error(result.error.message);
    });
  });

  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-5">
      {/* Honeypot: hidden from people, tempting for bots. */}
      <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
        <label htmlFor="website">Website</label>
        <input id="website" tabIndex={-1} autoComplete="off" {...register("website")} />
      </div>

      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Nama orang tua" htmlFor="parentName" error={errors.parentName?.message}>
          <Input autoComplete="name" {...fieldA11y("parentName", errors.parentName?.message)} {...register("parentName")} />
        </Field>
        <Field
          label="Nomor WhatsApp"
          htmlFor="parentPhone"
          error={errors.parentPhone?.message}
          hint="Konfirmasi dan pengingat jadwal dikirim lewat WhatsApp."
        >
          <Input
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            placeholder="0812 3456 7890"
            {...fieldA11y("parentPhone", errors.parentPhone?.message)}
            {...register("parentPhone")}
          />
        </Field>
      </div>

      <Field label="Email (opsional)" htmlFor="parentEmail" error={errors.parentEmail?.message}>
        <Input
          type="email"
          autoComplete="email"
          {...fieldA11y("parentEmail", errors.parentEmail?.message)}
          {...register("parentEmail")}
        />
      </Field>

      <div className="grid gap-5 sm:grid-cols-[1fr_8rem]">
        <Field label="Nama anak" htmlFor="childName" error={errors.childName?.message}>
          <Input {...fieldA11y("childName", errors.childName?.message)} {...register("childName")} />
        </Field>
        <Field
          label={
            <>
              Usia anak{" "}
              <span aria-hidden="true" className="text-destructive">
                *
              </span>
            </>
          }
          htmlFor="childAge"
          error={errors.childAge?.message}
        >
          <Input
            type="number"
            required
            inputMode="numeric"
            min={4}
            max={17}
            {...fieldA11y("childAge", errors.childAge?.message)}
            {...register("childAge", { setValueAs: (v) => (v === "" ? undefined : Number(v)) })}
          />
        </Field>
      </div>

      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Cabang" htmlFor="branchId" error={errors.branchId?.message}>
          <NativeSelect {...fieldA11y("branchId", errors.branchId?.message)} {...register("branchId")}>
            <option value="">Pilih cabang</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
                {b.city ? ` — ${b.city}` : ""}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label="Minat kelas" htmlFor="preferredCourseId" error={errors.preferredCourseId?.message}>
          <NativeSelect
            {...fieldA11y("preferredCourseId", errors.preferredCourseId?.message)}
            {...register("preferredCourseId")}
          >
            <option value="">Belum tahu — bantu rekomendasikan</option>
            {suitableCourses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ({c.minAge}–{c.maxAge} th)
              </option>
            ))}
          </NativeSelect>
        </Field>
      </div>

      <div className="grid gap-2">
        <label className="flex items-start gap-3 text-sm leading-relaxed">
          <input
            type="checkbox"
            className="mt-1 size-4 accent-[var(--primary)]"
            aria-invalid={errors.consent ? true : undefined}
            {...register("consent")}
          />
          <span>
            Saya setuju RACER menyimpan data ini dan menghubungi saya lewat WhatsApp/email terkait Free Trial, sesuai
            Kebijakan Privasi (UU PDP).
          </span>
        </label>
        {errors.consent?.message ? (
          <p role="alert" className="text-sm text-destructive">
            {errors.consent.message}
          </p>
        ) : null}
      </div>

      {TURNSTILE_SITE_KEY ? <Turnstile siteKey={TURNSTILE_SITE_KEY} onToken={onTurnstileToken} /> : null}

      <Button type="submit" size="lg" disabled={pending} className="w-full sm:w-auto sm:justify-self-start">
        {pending ? <Loader2 className="animate-spin" /> : <Sparkles />}
        Lanjut pilih jadwal trial
      </Button>
    </form>
  );
}
