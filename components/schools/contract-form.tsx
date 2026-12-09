"use client";

import { useMemo, useState } from "react";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { saveContractAction } from "@/lib/actions/schools.actions";
import { DAY_LABEL, PRICING_MODEL_LABEL, PRICING_MODELS, type PricingModelValue } from "@/lib/constants/schools";
import { contractValue, countSessions, instalmentPlan } from "@/lib/services/schools/school-math";
import { formatIDR } from "@/lib/utils/money";
import { Button } from "@/components/ui/button";
import { Field, fieldA11y } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { useRunner } from "./use-runner";

type Option = { id: string; label: string };
type Slot = { dayOfWeek: number; startTime: string; endTime: string };

export interface ContractValues {
  contractId?: string;
  schoolId: string;
  dealId?: string | null;
  courseId: string;
  teacherId: string;
  title: string;
  academicYear: string;
  termLabel?: string | null;
  startDate: string;
  endDate: string;
  pricingModel: PricingModelValue;
  pricePerStudent: number;
  minBilledStudents: number;
  flatFee: number;
  installments: number;
  taxPercent: number;
  paymentTermDays: number;
  maxStudents: number;
  weeklySchedule: Slot[];
  location?: string | null;
  notes?: string | null;
}

const num = (s: string) => (s.trim() === "" ? 0 : Number(s.replace(/[^\d.]/g, "")) || 0);

export function ContractForm({
  initial,
  schools,
  deals,
  courses,
  teachers,
}: {
  initial: ContractValues;
  schools: Option[];
  deals: (Option & { schoolId: string })[];
  courses: Option[];
  teachers: Option[];
}) {
  const { pending, errors, run, router } = useRunner();
  const onSaved = (id: string) => router.push(`/schools/contracts/${id}`);
  const [v, setV] = useState(initial);
  const set = <K extends keyof ContractValues>(k: K, value: ContractValues[K]) => setV((x) => ({ ...x, [k]: value }));
  const slot = (i: number, patch: Partial<Slot>) => set("weeklySchedule", v.weeklySchedule.map((s, j) => (j === i ? { ...s, ...patch } : s)));

  const preview = useMemo(() => {
    if (!v.startDate || !v.endDate || v.endDate < v.startDate) return null;
    const sessions = countSessions(v.startDate, v.endDate, v.weeklySchedule.map((s) => s.dayOfWeek));
    const students = Math.max(v.minBilledStudents, Math.min(v.maxStudents, v.minBilledStudents || v.maxStudents));
    const value = contractValue({
      pricingModel: v.pricingModel,
      startKey: v.startDate,
      endKey: v.endDate,
      pricePerStudent: v.pricePerStudent,
      flatFee: v.flatFee,
      students,
      minStudents: v.minBilledStudents,
    });
    const plan = v.pricingModel === "FLAT_PER_TERM" && v.flatFee > 0 ? instalmentPlan({ startKey: v.startDate, endKey: v.endDate, flatFee: v.flatFee, count: v.installments }) : [];
    return { sessions, students, value, plan };
  }, [v]);

  return (
    <form
      noValidate
      className="grid gap-6"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => saveContractAction({ ...v, dealId: v.dealId ?? "", termLabel: v.termLabel ?? "", location: v.location ?? "", notes: v.notes ?? "" }), {
          success: (d) => `Contract ${d.number} saved`,
          onOk: (d) => onSaved(d.id),
          refresh: false,
        });
      }}
    >
      <section className="grid gap-3 sm:grid-cols-2">
        <Field label="School" htmlFor="c-school" error={errors.schoolId}>
          <NativeSelect value={v.schoolId} onChange={(e) => setV((x) => ({ ...x, schoolId: e.target.value, dealId: "" }))} disabled={!!initial.contractId} {...fieldA11y("c-school", errors.schoolId)}>
            <option value="">Choose…</option>
            {schools.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label="Opportunity (pipeline)" htmlFor="c-deal" hint="Moves the deal forward automatically">
          <NativeSelect value={v.dealId ?? ""} onChange={(e) => set("dealId", e.target.value)} {...fieldA11y("c-deal")}>
            <option value="">—</option>
            {deals
              .filter((d) => d.schoolId === v.schoolId)
              .map((d) => (
                <option key={d.id} value={d.id}>
                  {d.label}
                </option>
              ))}
          </NativeSelect>
        </Field>
        <Field label="Programme title" htmlFor="c-title" error={errors.title}>
          <Input value={v.title} onChange={(e) => set("title", e.target.value)} placeholder="Ekstrakurikuler Robotik Kelas 4–6" {...fieldA11y("c-title", errors.title)} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Academic year" htmlFor="c-year" error={errors.academicYear}>
            <Input value={v.academicYear} onChange={(e) => set("academicYear", e.target.value)} placeholder="2026/2027" {...fieldA11y("c-year", errors.academicYear)} />
          </Field>
          <Field label="Term" htmlFor="c-term">
            <Input value={v.termLabel ?? ""} onChange={(e) => set("termLabel", e.target.value)} placeholder="Semester Ganjil" {...fieldA11y("c-term")} />
          </Field>
        </div>
        <Field label="Course / curriculum" htmlFor="c-course" error={errors.courseId}>
          <NativeSelect value={v.courseId} onChange={(e) => set("courseId", e.target.value)} {...fieldA11y("c-course", errors.courseId)}>
            <option value="">Choose…</option>
            {courses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label="Instructor" htmlFor="c-teacher" error={errors.teacherId}>
          <NativeSelect value={v.teacherId} onChange={(e) => set("teacherId", e.target.value)} {...fieldA11y("c-teacher", errors.teacherId)}>
            <option value="">Choose…</option>
            {teachers.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Start" htmlFor="c-start" error={errors.startDate}>
            <Input type="date" value={v.startDate} onChange={(e) => set("startDate", e.target.value)} {...fieldA11y("c-start", errors.startDate)} />
          </Field>
          <Field label="End" htmlFor="c-end" error={errors.endDate}>
            <Input type="date" value={v.endDate} onChange={(e) => set("endDate", e.target.value)} {...fieldA11y("c-end", errors.endDate)} />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Max pupils" htmlFor="c-max" error={errors.maxStudents}>
            <Input inputMode="numeric" value={v.maxStudents || ""} onChange={(e) => set("maxStudents", num(e.target.value))} {...fieldA11y("c-max", errors.maxStudents)} />
          </Field>
          <Field label="Where at the school" htmlFor="c-loc">
            <Input value={v.location ?? ""} onChange={(e) => set("location", e.target.value)} placeholder="Lab komputer" {...fieldA11y("c-loc")} />
          </Field>
        </div>
      </section>

      <section className="grid gap-2">
        <h3 className="text-sm font-semibold">Weekly class times</h3>
        {errors.weeklySchedule ? <p className="text-sm text-destructive">{errors.weeklySchedule}</p> : null}
        {v.weeklySchedule.map((s, i) => (
          <div key={i} className="grid grid-cols-[1fr_7rem_7rem_auto] items-center gap-2">
            <NativeSelect value={s.dayOfWeek} onChange={(e) => slot(i, { dayOfWeek: Number(e.target.value) })} aria-label="Day">
              {DAY_LABEL.map((d, n) => (
                <option key={d} value={n}>
                  {d}
                </option>
              ))}
            </NativeSelect>
            <Input type="time" value={s.startTime} onChange={(e) => slot(i, { startTime: e.target.value })} aria-label="Start time" />
            <Input type="time" value={s.endTime} onChange={(e) => slot(i, { endTime: e.target.value })} aria-label="End time" />
            <Button type="button" size="sm" variant="ghost" aria-label="Remove time" disabled={v.weeklySchedule.length === 1} onClick={() => set("weeklySchedule", v.weeklySchedule.filter((_, j) => j !== i))}>
              <Trash2 />
            </Button>
          </div>
        ))}
        <Button type="button" size="sm" variant="outline" className="w-fit" onClick={() => set("weeklySchedule", [...v.weeklySchedule, { dayOfWeek: 5, startTime: "13:00", endTime: "14:30" }])}>
          <Plus /> Add a weekly time
        </Button>
      </section>

      <section className="grid gap-3">
        <h3 className="text-sm font-semibold">Pricing (school pays)</h3>
        <div className="flex flex-wrap gap-2">
          {PRICING_MODELS.map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => set("pricingModel", m)}
              className={`rounded-full border px-3 py-1 text-sm ${v.pricingModel === m ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted"}`}
            >
              {PRICING_MODEL_LABEL[m]}
            </button>
          ))}
        </div>
        {v.pricingModel === "PER_STUDENT_MONTHLY" ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Price per pupil per month (Rp)" htmlFor="c-price" error={errors.pricePerStudent}>
              <Input inputMode="numeric" value={v.pricePerStudent || ""} onChange={(e) => set("pricePerStudent", num(e.target.value))} placeholder="150000" {...fieldA11y("c-price", errors.pricePerStudent)} />
            </Field>
            <Field label="Minimum billed pupils" htmlFor="c-min" hint="Billed even if fewer enrol">
              <Input inputMode="numeric" value={v.minBilledStudents || ""} onChange={(e) => set("minBilledStudents", num(e.target.value))} placeholder="15" {...fieldA11y("c-min")} />
            </Field>
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Fee for the whole term (Rp)" htmlFor="c-flat" error={errors.flatFee}>
              <Input inputMode="numeric" value={v.flatFee || ""} onChange={(e) => set("flatFee", num(e.target.value))} placeholder="36000000" {...fieldA11y("c-flat", errors.flatFee)} />
            </Field>
            <Field label="Instalments" htmlFor="c-inst">
              <Input inputMode="numeric" value={v.installments} onChange={(e) => set("installments", Math.max(1, Math.min(12, num(e.target.value) || 1)))} {...fieldA11y("c-inst")} />
            </Field>
          </div>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="PPN %" htmlFor="c-tax" hint="0 if the school is not charged VAT">
            <Input inputMode="decimal" value={v.taxPercent} onChange={(e) => set("taxPercent", num(e.target.value))} {...fieldA11y("c-tax")} />
          </Field>
          <Field label="Payment terms (days)" htmlFor="c-terms">
            <Input inputMode="numeric" value={v.paymentTermDays} onChange={(e) => set("paymentTermDays", num(e.target.value))} {...fieldA11y("c-terms")} />
          </Field>
        </div>
        {preview ? (
          <div className="grid gap-1 rounded-md bg-muted/40 p-3 text-sm">
            <span>
              About <b>{preview.sessions}</b> sessions in the term · contract value ≈ <b className="tabular-nums">{formatIDR(preview.value)}</b>
              {v.pricingModel === "PER_STUDENT_MONTHLY" ? ` at ${preview.students} pupils` : ""}
            </span>
            {preview.plan.length ? (
              <span className="text-xs text-muted-foreground">
                Instalments: {preview.plan.map((p) => `${p.issueDate} ${formatIDR(p.amount)}`).join(" · ")}
              </span>
            ) : v.pricingModel === "PER_STUDENT_MONTHLY" ? (
              <span className="text-xs text-muted-foreground">Invoiced on the 1st of each month for the pupils enrolled that month (partial months prorated).</span>
            ) : null}
          </div>
        ) : null}
      </section>

      <Field label="Terms & notes (printed on the contract)" htmlFor="c-notes">
        <Textarea rows={4} value={v.notes ?? ""} onChange={(e) => set("notes", e.target.value)} placeholder="Sekolah menyediakan ruang & proyektor. RACER menyediakan kit robotik dan instruktur…" {...fieldA11y("c-notes")} />
      </Field>

      <div className="flex justify-end">
        <Button type="submit" disabled={pending}>
          {pending ? <Loader2 className="animate-spin" /> : null} {initial.contractId ? "Save contract" : "Create draft contract"}
        </Button>
      </div>
    </form>
  );
}
