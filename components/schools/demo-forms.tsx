"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { recordDemoResultAction, saveDemoAction } from "@/lib/actions/schools.actions";
import { DEMO_OUTCOME_LABEL, DEMO_OUTCOMES } from "@/lib/constants/schools";
import { Button } from "@/components/ui/button";
import { Field, fieldA11y } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { int, str, useRunner } from "./use-runner";

type Option = { id: string; label: string };

export function DemoForm({
  schools,
  schoolId,
  deals,
  teachers,
  today,
}: {
  /** Pick a school (demos page) or pass a fixed schoolId (school page). */
  schools?: Option[];
  schoolId?: string;
  deals: (Option & { schoolId: string })[];
  teachers: Option[];
  today: string;
}) {
  const { pending, errors, run } = useRunner();
  const [school, setSchool] = useState(schoolId ?? "");
  const dealOptions = deals.filter((d) => d.schoolId === school);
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
            saveDemoAction({
              schoolId: school,
              dealId: str(fd, "dealId"),
              date: str(fd, "date"),
              time: str(fd, "time"),
              durationMinutes: int(fd, "durationMinutes") ?? 90,
              teacherId: str(fd, "teacherId"),
              location: str(fd, "location"),
              audience: str(fd, "audience"),
              expectedParticipants: int(fd, "expectedParticipants"),
              kitsNote: str(fd, "kitsNote"),
            }),
          { success: "Demo scheduled", onOk: () => form.reset() },
        );
      }}
    >
      {schools ? (
        <Field label="School" htmlFor="dm-school" error={errors.schoolId}>
          <NativeSelect value={school} onChange={(e) => setSchool(e.target.value)} {...fieldA11y("dm-school", errors.schoolId)}>
            <option value="">Choose…</option>
            {schools.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </NativeSelect>
        </Field>
      ) : null}
      <Field label="Opportunity" htmlFor="dm-deal">
        <NativeSelect name="dealId" defaultValue={dealOptions[0]?.id ?? ""} key={school} {...fieldA11y("dm-deal")}>
          <option value="">—</option>
          {dealOptions.map((d) => (
            <option key={d.id} value={d.id}>
              {d.label}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <div className="grid grid-cols-3 gap-3">
        <Field label="Date" htmlFor="dm-date" error={errors.date}>
          <Input name="date" type="date" defaultValue={today} {...fieldA11y("dm-date", errors.date)} />
        </Field>
        <Field label="Time" htmlFor="dm-time" error={errors.time}>
          <Input name="time" type="time" defaultValue="09:00" {...fieldA11y("dm-time", errors.time)} />
        </Field>
        <Field label="Minutes" htmlFor="dm-dur">
          <Input name="durationMinutes" inputMode="numeric" defaultValue={90} {...fieldA11y("dm-dur")} />
        </Field>
      </div>
      <Field label="Instructor" htmlFor="dm-teacher" error={errors.teacherId}>
        <NativeSelect name="teacherId" defaultValue="" {...fieldA11y("dm-teacher", errors.teacherId)}>
          <option value="">Not assigned yet</option>
          {teachers.map((t) => (
            <option key={t.id} value={t.id}>
              {t.label}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Where" htmlFor="dm-loc">
          <Input name="location" placeholder="Aula / Lab komputer" {...fieldA11y("dm-loc")} />
        </Field>
        <Field label="Audience" htmlFor="dm-aud">
          <Input name="audience" placeholder="Kelas 4–6 + guru" {...fieldA11y("dm-aud")} />
        </Field>
      </div>
      <div className="grid grid-cols-[8rem_1fr] gap-3">
        <Field label="Participants" htmlFor="dm-exp">
          <Input name="expectedParticipants" inputMode="numeric" {...fieldA11y("dm-exp")} />
        </Field>
        <Field label="Kits to bring" htmlFor="dm-kits">
          <Input name="kitsNote" placeholder="6× LEGO Spike, 2 laptop, proyektor" {...fieldA11y("dm-kits")} />
        </Field>
      </div>
      <div className="flex justify-end">
        <Button type="submit" disabled={pending || !school}>
          {pending ? <Loader2 className="animate-spin" /> : null} Schedule demo
        </Button>
      </div>
    </form>
  );
}

export function DemoResultForm({ demoId, expected }: { demoId: string; expected?: number | null }) {
  const { pending, errors, run } = useRunner();
  const [open, setOpen] = useState(false);
  if (!open) {
    return (
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        Record result
      </Button>
    );
  }
  return (
    <form
      noValidate
      className="grid gap-2 rounded-md border p-3"
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        run(
          () =>
            recordDemoResultAction({
              demoId,
              status: str(fd, "status"),
              outcome: str(fd, "outcome") || undefined,
              actualParticipants: int(fd, "actualParticipants"),
              feedback: str(fd, "feedback"),
            }),
          { success: "Demo result saved", onOk: () => setOpen(false) },
        );
      }}
    >
      <div className="grid grid-cols-3 gap-2">
        <NativeSelect name="status" defaultValue="DONE" aria-label="Status">
          <option value="DONE">Held</option>
          <option value="NO_SHOW">No-show</option>
          <option value="CANCELLED">Cancelled</option>
        </NativeSelect>
        <NativeSelect name="outcome" defaultValue="INTERESTED" aria-label="Outcome" aria-invalid={!!errors.outcome}>
          {DEMO_OUTCOMES.map((o) => (
            <option key={o} value={o}>
              {DEMO_OUTCOME_LABEL[o]}
            </option>
          ))}
        </NativeSelect>
        <Input name="actualParticipants" inputMode="numeric" defaultValue={expected ?? ""} placeholder="Participants" aria-label="Participants" />
      </div>
      <Textarea name="feedback" rows={2} placeholder="Feedback from the school, questions asked, next step…" aria-label="Feedback" />
      <div className="flex justify-end gap-2">
        <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>
          Cancel
        </Button>
        <Button type="submit" size="sm" disabled={pending}>
          {pending ? <Loader2 className="animate-spin" /> : null} Save
        </Button>
      </div>
    </form>
  );
}
