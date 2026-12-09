"use client";

import { useState } from "react";
import { Loader2, Trash2 } from "lucide-react";
import {
  deleteSchoolContactAction,
  logSchoolActivityAction,
  moveDealStageAction,
  saveDealAction,
  saveSchoolAction,
  saveSchoolContactAction,
} from "@/lib/actions/schools.actions";
import { DEAL_STAGE_LABEL, DEAL_STAGES, LOGGABLE_ACTIVITY_TYPES, SCHOOL_ACTIVITY_LABEL, SCHOOL_LEVEL_LABEL, SCHOOL_LEVELS, type DealStageValue } from "@/lib/constants/schools";
import { Button } from "@/components/ui/button";
import { Field, fieldA11y } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { int, rupiah, str, useRunner } from "./use-runner";

type Option = { id: string; label: string };

// ── School ──────────────────────────────────────────────────────────────────────

export interface SchoolValues {
  schoolId?: string;
  branchId: string;
  name: string;
  level: string;
  address?: string | null;
  city?: string | null;
  phone?: string | null;
  email?: string | null;
  npwp?: string | null;
  studentPopulation?: number | null;
  ownerId?: string | null;
  notes?: string | null;
  isActive: boolean;
}

export function SchoolForm({ school, branches, staff, onDone }: { school?: SchoolValues; branches: Option[]; staff: Option[]; onDone?: (id: string) => void }) {
  const { pending, errors, run } = useRunner();
  return (
    <form
      noValidate
      className="grid gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const fd = new FormData(form);
        run(
          () =>
            saveSchoolAction({
              schoolId: school?.schoolId,
              branchId: str(fd, "branchId"),
              name: str(fd, "name"),
              level: str(fd, "level"),
              address: str(fd, "address"),
              city: str(fd, "city"),
              phone: str(fd, "phone"),
              email: str(fd, "email"),
              npwp: str(fd, "npwp"),
              studentPopulation: int(fd, "studentPopulation"),
              ownerId: str(fd, "ownerId"),
              notes: str(fd, "notes"),
              isActive: school ? fd.get("isActive") === "on" : true,
            }),
          {
            success: (d) => (school ? "School saved" : `School ${d.code} added`),
            onOk: (d) => {
              if (!school) form.reset();
              onDone?.(d.id);
            },
          },
        );
      }}
    >
      <Field label="School name" htmlFor="s-name" error={errors.name}>
        <Input name="name" defaultValue={school?.name} placeholder="SD Islam Al-Azhar 12" {...fieldA11y("s-name", errors.name)} />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Level" htmlFor="s-level">
          <NativeSelect name="level" defaultValue={school?.level ?? "SD"} {...fieldA11y("s-level")}>
            {SCHOOL_LEVELS.map((l) => (
              <option key={l} value={l}>
                {SCHOOL_LEVEL_LABEL[l]}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label="Served by branch" htmlFor="s-branch" error={errors.branchId}>
          <NativeSelect name="branchId" defaultValue={school?.branchId ?? (branches.length === 1 ? branches[0]!.id : "")} disabled={!!school} {...fieldA11y("s-branch", errors.branchId)}>
            <option value="">Choose…</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.label}
              </option>
            ))}
          </NativeSelect>
          {school ? <input type="hidden" name="branchId" value={school.branchId} /> : null}
        </Field>
      </div>
      <Field label="Address" htmlFor="s-address">
        <Input name="address" defaultValue={school?.address ?? ""} {...fieldA11y("s-address")} />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="City" htmlFor="s-city">
          <Input name="city" defaultValue={school?.city ?? ""} placeholder="Depok" {...fieldA11y("s-city")} />
        </Field>
        <Field label="Pupils (approx.)" htmlFor="s-pop">
          <Input name="studentPopulation" inputMode="numeric" defaultValue={school?.studentPopulation ?? ""} {...fieldA11y("s-pop")} />
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Phone" htmlFor="s-phone">
          <Input name="phone" type="tel" defaultValue={school?.phone ?? ""} {...fieldA11y("s-phone")} />
        </Field>
        <Field label="Email" htmlFor="s-email" error={errors.email}>
          <Input name="email" type="email" defaultValue={school?.email ?? ""} {...fieldA11y("s-email", errors.email)} />
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="NPWP (for invoices)" htmlFor="s-npwp">
          <Input name="npwp" defaultValue={school?.npwp ?? ""} {...fieldA11y("s-npwp")} />
        </Field>
        <Field label="Account manager" htmlFor="s-owner">
          <NativeSelect name="ownerId" defaultValue={school?.ownerId ?? ""} {...fieldA11y("s-owner")}>
            <option value="">Me</option>
            {staff.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </NativeSelect>
        </Field>
      </div>
      <Field label="Notes" htmlFor="s-notes">
        <Textarea name="notes" rows={2} defaultValue={school?.notes ?? ""} {...fieldA11y("s-notes")} />
      </Field>
      {school ? (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="isActive" defaultChecked={school.isActive} className="size-4 accent-[var(--primary)]" /> Active
        </label>
      ) : null}
      <div className="flex justify-end">
        <Button type="submit" disabled={pending}>
          {pending ? <Loader2 className="animate-spin" /> : null} {school ? "Save school" : "Add school"}
        </Button>
      </div>
    </form>
  );
}

// ── Contacts ────────────────────────────────────────────────────────────────────

export function ContactForm({ schoolId }: { schoolId: string }) {
  const { pending, errors, run } = useRunner();
  return (
    <form
      noValidate
      className="grid gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const fd = new FormData(form);
        run(
          () =>
            saveSchoolContactAction({
              schoolId,
              fullName: str(fd, "fullName"),
              position: str(fd, "position"),
              phone: str(fd, "phone"),
              email: str(fd, "email"),
              isPrimary: fd.get("isPrimary") === "on",
              isBilling: fd.get("isBilling") === "on",
            }),
          { success: "Contact added", onOk: () => form.reset() },
        );
      }}
    >
      <div className="grid grid-cols-2 gap-2">
        <Input name="fullName" placeholder="Name" aria-label="Contact name" aria-invalid={!!errors.fullName} />
        <Input name="position" placeholder="Kepala Sekolah / Bendahara" aria-label="Position" />
        <Input name="phone" type="tel" placeholder="Phone / WhatsApp" aria-label="Phone" />
        <Input name="email" type="email" placeholder="Email" aria-label="Email" aria-invalid={!!errors.email} />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-4 text-sm">
          <label className="flex items-center gap-1.5">
            <input type="checkbox" name="isPrimary" className="size-4 accent-[var(--primary)]" /> Main contact
          </label>
          <label className="flex items-center gap-1.5">
            <input type="checkbox" name="isBilling" className="size-4 accent-[var(--primary)]" /> Receives invoices
          </label>
        </div>
        <Button type="submit" size="sm" variant="outline" disabled={pending}>
          {pending ? <Loader2 className="animate-spin" /> : null} Add contact
        </Button>
      </div>
    </form>
  );
}

export function DeleteContactButton({ contactId }: { contactId: string }) {
  const { pending, run } = useRunner();
  return (
    <Button
      size="sm"
      variant="ghost"
      aria-label="Remove contact"
      disabled={pending}
      onClick={() => {
        if (window.confirm("Remove this contact?")) run(() => deleteSchoolContactAction({ contactId }));
      }}
    >
      <Trash2 />
    </Button>
  );
}

// ── Deals ───────────────────────────────────────────────────────────────────────

export interface DealValues {
  dealId?: string;
  title: string;
  courseId?: string | null;
  expectedStudents?: number | null;
  expectedValue: number;
  expectedStartDate?: string | null;
  ownerId?: string | null;
  nextStep?: string | null;
  nextFollowUpOn?: string | null;
}

export function DealForm({ schoolId, deal, courses, staff, onDone }: { schoolId: string; deal?: DealValues; courses: Option[]; staff: Option[]; onDone?: () => void }) {
  const { pending, errors, run } = useRunner();
  return (
    <form
      noValidate
      className="grid gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const fd = new FormData(form);
        run(
          () =>
            saveDealAction({
              dealId: deal?.dealId,
              schoolId,
              title: str(fd, "title"),
              courseId: str(fd, "courseId"),
              expectedStudents: int(fd, "expectedStudents"),
              expectedValue: rupiah(fd, "expectedValue"),
              expectedStartDate: str(fd, "expectedStartDate"),
              ownerId: str(fd, "ownerId"),
              nextStep: str(fd, "nextStep"),
              nextFollowUpOn: str(fd, "nextFollowUpOn"),
            }),
          {
            success: deal ? "Opportunity saved" : "Opportunity added",
            onOk: () => {
              if (!deal) form.reset();
              onDone?.();
            },
          },
        );
      }}
    >
      <Field label="Opportunity" htmlFor="d-title" error={errors.title}>
        <Input name="title" defaultValue={deal?.title} placeholder="Ekskul Robotik 2026/2027" {...fieldA11y("d-title", errors.title)} />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Programme" htmlFor="d-course">
          <NativeSelect name="courseId" defaultValue={deal?.courseId ?? ""} {...fieldA11y("d-course")}>
            <option value="">Not decided</option>
            {courses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label="Expected pupils" htmlFor="d-students">
          <Input name="expectedStudents" inputMode="numeric" defaultValue={deal?.expectedStudents ?? ""} {...fieldA11y("d-students")} />
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Expected value per term (Rp)" htmlFor="d-value" error={errors.expectedValue}>
          <Input name="expectedValue" inputMode="numeric" defaultValue={deal?.expectedValue || ""} placeholder="30000000" {...fieldA11y("d-value", errors.expectedValue)} />
        </Field>
        <Field label="Expected start" htmlFor="d-start">
          <Input name="expectedStartDate" type="date" defaultValue={deal?.expectedStartDate ?? ""} {...fieldA11y("d-start")} />
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Next step" htmlFor="d-next">
          <Input name="nextStep" defaultValue={deal?.nextStep ?? ""} placeholder="Kirim proposal ke Kepsek" {...fieldA11y("d-next")} />
        </Field>
        <Field label="Follow up on" htmlFor="d-follow">
          <Input name="nextFollowUpOn" type="date" defaultValue={deal?.nextFollowUpOn ?? ""} {...fieldA11y("d-follow")} />
        </Field>
      </div>
      <Field label="Owner" htmlFor="d-owner">
        <NativeSelect name="ownerId" defaultValue={deal?.ownerId ?? ""} {...fieldA11y("d-owner")}>
          <option value="">Me</option>
          {staff.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <div className="flex justify-end gap-2">
        {onDone && deal ? (
          <Button type="button" variant="ghost" onClick={onDone}>
            Cancel
          </Button>
        ) : null}
        <Button type="submit" disabled={pending}>
          {pending ? <Loader2 className="animate-spin" /> : null} {deal ? "Save" : "Add opportunity"}
        </Button>
      </div>
    </form>
  );
}

export function DealStageSelect({ dealId, stage, compact }: { dealId: string; stage: DealStageValue; compact?: boolean }) {
  const { pending, run } = useRunner();
  return (
    <NativeSelect
      aria-label="Stage"
      value={stage}
      disabled={pending}
      className={compact ? "h-8 text-xs" : undefined}
      onChange={(e) => {
        const next = e.target.value as DealStageValue;
        let lostReason: string | undefined;
        if (next === "LOST") {
          lostReason = window.prompt("Why was it lost? (budget, competitor, timing…)")?.trim();
          if (!lostReason) {
            e.target.value = stage;
            return;
          }
        }
        run(() => moveDealStageAction({ dealId, stage: next, lostReason }), { success: `Moved to ${DEAL_STAGE_LABEL[next]}` });
      }}
    >
      {DEAL_STAGES.map((s) => (
        <option key={s} value={s}>
          {DEAL_STAGE_LABEL[s]}
        </option>
      ))}
    </NativeSelect>
  );
}

// ── Activity log ────────────────────────────────────────────────────────────────

export function ActivityForm({ schoolId, deals }: { schoolId: string; deals: Option[] }) {
  const { pending, errors, run } = useRunner();
  const [type, setType] = useState<string>("CALL");
  return (
    <form
      noValidate
      className="grid gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const fd = new FormData(form);
        run(
          () =>
            logSchoolActivityAction({
              schoolId,
              dealId: str(fd, "dealId"),
              type,
              summary: str(fd, "summary"),
              followUpOn: str(fd, "followUpOn"),
            }),
          { success: "Logged", onOk: () => form.reset() },
        );
      }}
    >
      <div className="flex flex-wrap gap-1">
        {LOGGABLE_ACTIVITY_TYPES.map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setType(t)}
            className={`rounded-full border px-2.5 py-0.5 text-xs ${type === t ? "border-primary bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted"}`}
          >
            {SCHOOL_ACTIVITY_LABEL[t]}
          </button>
        ))}
      </div>
      <Textarea name="summary" rows={2} placeholder="Ditelepon Bu Rina (Wakasek): tertarik, minta jadwal demo minggu depan" aria-label="What happened" aria-invalid={!!errors.summary} />
      <div className="grid grid-cols-[1fr_auto_auto] items-center gap-2">
        <NativeSelect name="dealId" defaultValue={deals[0]?.id ?? ""} aria-label="Opportunity">
          <option value="">No opportunity</option>
          {deals.map((d) => (
            <option key={d.id} value={d.id}>
              {d.label}
            </option>
          ))}
        </NativeSelect>
        <Input name="followUpOn" type="date" aria-label="Next follow-up" title="Next follow-up" className="w-40" />
        <Button type="submit" size="sm" disabled={pending}>
          {pending ? <Loader2 className="animate-spin" /> : null} Log
        </Button>
      </div>
    </form>
  );
}
