"use client";

import { useCallback, useEffect, useMemo, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { CalendarDays, Loader2, Send, Users } from "lucide-react";
import { toast } from "sonner";
import { submitRegistrationAction } from "@/lib/actions/registration.actions";
import { cn } from "@/lib/utils/cn";
import { formatIDR } from "@/lib/utils/money";
import {
  publicRegistrationSchema,
  type PublicRegistrationFormValues,
  type PublicRegistrationInput,
} from "@/lib/validations/registration";
import { Turnstile } from "@/components/crm/turnstile";
import { Button } from "@/components/ui/button";
import { Field, fieldA11y } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";

export interface RegistrationBranchOption {
  id: string;
  name: string;
  city: string | null;
}

export interface RegistrationPlanOption {
  id: string;
  name: string;
  cycle: string;
  price: number;
  registrationFee: number;
  termMonths: number | null;
  sessionsIncluded: number | null;
}

export interface RegistrationClassOption {
  batchId: string;
  branchId: string;
  batchName: string;
  courseName: string;
  courseDescription: string | null;
  minAge: number;
  maxAge: number;
  schedule: string;
  startDate: string;
  seatsLeft: number;
  plans: RegistrationPlanOption[];
}

const TURNSTILE_SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;

function cycleLabel(p: RegistrationPlanOption) {
  switch (p.cycle) {
    case "MONTHLY":
      return "per bulan";
    case "TERM":
      return p.termMonths ? `paket ${p.termMonths} bulan` : "per paket";
    case "PACKAGE":
      return p.sessionsIncluded ? `paket ${p.sessionsIncluded} sesi` : "per paket";
    default:
      return "sekali bayar";
  }
}

const dateLabel = (key: string) =>
  new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(`${key}T00:00:00Z`),
  );

export function RegistrationForm({
  branches,
  classes,
}: {
  branches: RegistrationBranchOption[];
  classes: RegistrationClassOption[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  const form = useForm<PublicRegistrationFormValues, unknown, PublicRegistrationInput>({
    resolver: zodResolver(publicRegistrationSchema),
    defaultValues: {
      branchId: branches.length === 1 ? branches[0]!.id : "",
      parentName: "",
      parentPhone: "",
      parentEmail: "",
      childName: "",
      batchId: "",
      planId: "",
      consent: false,
      website: "",
    },
  });
  const { register, handleSubmit, setValue, setError, watch, formState } = form;
  const errors = formState.errors;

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

  const branchId = watch("branchId");
  const childAge = watch("childAge");
  const batchId = watch("batchId");
  const planId = watch("planId");
  const ageKnown = typeof childAge === "number" && !Number.isNaN(childAge);

  const visibleClasses = useMemo(
    () =>
      classes.filter(
        (c) => (!branchId || c.branchId === branchId) && (!ageKnown || (childAge! >= c.minAge && childAge! <= c.maxAge)),
      ),
    [classes, branchId, ageKnown, childAge],
  );
  const selectedClass = visibleClasses.find((c) => c.batchId === batchId);
  const selectedPlan = selectedClass?.plans.find((p) => p.id === planId);

  // Drop a class/plan choice that no longer fits the branch or age.
  useEffect(() => {
    if (batchId && !selectedClass) {
      setValue("batchId", "");
      setValue("planId", "");
    }
  }, [batchId, selectedClass, setValue]);
  useEffect(() => {
    if (selectedClass && !selectedPlan) {
      setValue("planId", selectedClass.plans.length === 1 ? selectedClass.plans[0]!.id : "");
    }
  }, [selectedClass, selectedPlan, setValue]);

  const onSubmit = handleSubmit((values) => {
    startTransition(async () => {
      const result = await submitRegistrationAction(values);
      if (result.ok) {
        router.push(`/daftar/${result.data.token}`);
        return;
      }
      for (const [field, messages] of Object.entries(result.error.fieldErrors ?? {})) {
        if (messages?.[0]) setError(field as keyof PublicRegistrationFormValues, { message: messages[0] });
      }
      toast.error(result.error.message);
    });
  });

  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-8">
      {/* Honeypot: hidden from people, tempting for bots. */}
      <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
        <label htmlFor="website">Website</label>
        <input id="website" tabIndex={-1} autoComplete="off" {...register("website")} />
      </div>

      <section className="grid gap-5">
        <h2 className="text-lg font-semibold">1. Data orang tua & anak</h2>
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Nama orang tua *" htmlFor="parentName" error={errors.parentName?.message}>
            <Input autoComplete="name" {...fieldA11y("parentName", errors.parentName?.message)} {...register("parentName")} />
          </Field>
          <Field
            label="Nomor HP / WhatsApp *"
            htmlFor="parentPhone"
            error={errors.parentPhone?.message}
            hint="Konfirmasi pendaftaran dan tagihan dikirim lewat WhatsApp."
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
          <Input type="email" autoComplete="email" {...fieldA11y("parentEmail", errors.parentEmail?.message)} {...register("parentEmail")} />
        </Field>
        <div className="grid gap-5 sm:grid-cols-[1fr_8rem]">
          <Field label="Nama anak *" htmlFor="childName" error={errors.childName?.message}>
            <Input {...fieldA11y("childName", errors.childName?.message)} {...register("childName")} />
          </Field>
          <Field label="Usia anak *" htmlFor="childAge" error={errors.childAge?.message}>
            <Input
              type="number"
              inputMode="numeric"
              min={3}
              max={18}
              {...fieldA11y("childAge", errors.childAge?.message)}
              {...register("childAge", { setValueAs: (v) => (v === "" ? undefined : Number(v)) })}
            />
          </Field>
        </div>
        {branches.length > 1 ? (
          <Field label="Cabang *" htmlFor="branchId" error={errors.branchId?.message}>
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
        ) : null}
      </section>

      <section className="grid gap-4">
        <div>
          <h2 className="text-lg font-semibold">2. Pilih kelas</h2>
          <p className="text-sm text-muted-foreground">
            {ageKnown ? `Kelas yang sesuai untuk usia ${childAge} tahun.` : "Isi usia anak untuk melihat kelas yang sesuai."}
          </p>
        </div>
        {visibleClasses.length === 0 ? (
          <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
            {branchId || branches.length <= 1
              ? "Belum ada kelas yang dibuka untuk usia ini. Hubungi admin RACER lewat WhatsApp untuk info jadwal berikutnya."
              : "Pilih cabang terlebih dahulu."}
          </p>
        ) : (
          <div role="radiogroup" aria-label="Kelas" className="grid gap-2">
            {visibleClasses.map((c) => {
              const active = c.batchId === batchId;
              return (
                <button
                  key={c.batchId}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => setValue("batchId", c.batchId, { shouldValidate: true })}
                  className={cn(
                    "grid gap-1 rounded-lg border p-4 text-left transition-colors",
                    active ? "border-primary bg-accent ring-2 ring-primary/30" : "hover:bg-muted/60",
                  )}
                >
                  <span className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="font-semibold">{c.courseName}</span>
                    <span className="text-xs text-muted-foreground">
                      {c.minAge}–{c.maxAge} tahun
                    </span>
                  </span>
                  <span className="text-sm text-muted-foreground">{c.batchName}</span>
                  <span className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
                    {c.schedule ? (
                      <span className="flex items-center gap-1.5">
                        <CalendarDays className="size-4 text-primary" /> {c.schedule}
                      </span>
                    ) : null}
                    <span className="flex items-center gap-1.5">
                      <Users className="size-4 text-primary" /> sisa {c.seatsLeft} kursi
                    </span>
                  </span>
                  <span className="text-xs text-muted-foreground">Mulai belajar {dateLabel(c.startDate)}</span>
                </button>
              );
            })}
          </div>
        )}
        {errors.batchId?.message ? (
          <p role="alert" className="text-sm text-destructive">
            {errors.batchId.message}
          </p>
        ) : null}
      </section>

      {selectedClass ? (
        <section className="grid gap-4">
          <h2 className="text-lg font-semibold">3. Pilih paket pembayaran</h2>
          <div role="radiogroup" aria-label="Paket pembayaran" className="grid gap-2 sm:grid-cols-2">
            {selectedClass.plans.map((p) => {
              const active = p.id === planId;
              return (
                <button
                  key={p.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => setValue("planId", p.id, { shouldValidate: true })}
                  className={cn(
                    "grid gap-1 rounded-lg border p-4 text-left transition-colors",
                    active ? "border-primary bg-accent ring-2 ring-primary/30" : "hover:bg-muted/60",
                  )}
                >
                  <span className="text-lg font-semibold tabular-nums">{formatIDR(p.price)}</span>
                  <span className="text-sm text-muted-foreground">{cycleLabel(p)}</span>
                  {p.registrationFee > 0 ? (
                    <span className="text-xs text-muted-foreground">+ biaya pendaftaran {formatIDR(p.registrationFee)}</span>
                  ) : null}
                </button>
              );
            })}
          </div>
          {errors.planId?.message ? (
            <p role="alert" className="text-sm text-destructive">
              {errors.planId.message}
            </p>
          ) : null}
          {selectedPlan ? (
            <div className="flex items-center justify-between rounded-lg bg-muted/60 p-4">
              <span className="text-sm">Pembayaran pertama</span>
              <span className="text-lg font-bold tabular-nums">{formatIDR(selectedPlan.price + selectedPlan.registrationFee)}</span>
            </div>
          ) : null}
        </section>
      ) : null}

      <div className="grid gap-2">
        <label className="flex items-start gap-3 text-sm leading-relaxed">
          <input
            type="checkbox"
            className="mt-1 size-4 accent-[var(--primary)]"
            aria-invalid={errors.consent ? true : undefined}
            {...register("consent")}
          />
          <span>
            Saya setuju RACER menyimpan data ini dan menghubungi saya lewat WhatsApp/email terkait pendaftaran dan tagihan, sesuai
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
        {pending ? <Loader2 className="animate-spin" /> : <Send />}
        Daftar & lanjut ke pembayaran
      </Button>
    </form>
  );
}
