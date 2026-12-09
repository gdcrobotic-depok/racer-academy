"use client";

import { useState, useTransition } from "react";
import { useForm, type FieldErrors, type UseFormRegister } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2, Pencil, Save, X } from "lucide-react";
import { toast } from "sonner";
import { updateTrialSlotAction } from "@/lib/actions/trial.actions";
import { dateKeyInZone, DEFAULT_TIMEZONE, formatTime, minuteOfDayInZone, minutesToHHMM } from "@/lib/utils/dates";
import { updateSlotSchema, type UpdateSlotFormValues, type UpdateSlotInput } from "@/lib/validations/trial";
import { CancelSlotButton } from "@/components/crm/cancel-slot-button";
import type { GeneratorOptions } from "@/components/crm/slot-generator-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, fieldA11y } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";

export interface TrialSlotItemData {
  id: string;
  branchId: string;
  teacherId: string;
  roomId: string;
  courseId: string | null;
  kitTypeId: string | null;
  startsAt: Date;
  endsAt: Date;
  capacity: number;
  bookedCount: number;
  isPublished: boolean;
  branch: { code: string; timezone: string };
  room: { name: string };
  course: { name: string } | null;
  kitType: { name: string } | null;
  teacher: { user: { fullName: string } };
}

const toNumber = (v: unknown) => (v === "" || v === null || v === undefined ? undefined : Number(v));

export function TrialSlotItem({ slot, options }: { slot: TrialSlotItemData; options: GeneratorOptions }) {
  const [editing, setEditing] = useState(false);
  const tz = slot.branch.timezone;
  const full = slot.bookedCount >= slot.capacity;

  return (
    <li className="grid gap-3 p-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="grid gap-0.5">
          <span className="font-medium tabular-nums">
            {formatTime(slot.startsAt, tz)}–{formatTime(slot.endsAt, tz)}
            <span className="ml-2 font-normal text-muted-foreground">
              {slot.branch.code} · {slot.room.name}
            </span>
          </span>
          <span className="text-muted-foreground">
            {slot.teacher.user.fullName} · {slot.course?.name ?? "Any course"}
            {slot.kitType ? ` · ${slot.kitType.name}` : ""}
          </span>
        </div>
        <div className="flex items-center gap-2">
          {!slot.isPublished ? <Badge variant="secondary">Hidden</Badge> : null}
          <Badge variant={full ? "secondary" : slot.bookedCount > 0 ? "warning" : "outline"}>
            {slot.bookedCount}/{slot.capacity} booked
          </Badge>
          <Button
            variant="ghost"
            size="icon"
            aria-label={editing ? "Close editor" : "Edit slot"}
            aria-expanded={editing}
            onClick={() => setEditing((v) => !v)}
          >
            {editing ? <X /> : <Pencil />}
          </Button>
          {slot.bookedCount === 0 ? <CancelSlotButton slotId={slot.id} /> : null}
        </div>
      </div>
      {editing ? <EditSlotForm slot={slot} options={options} onDone={() => setEditing(false)} /> : null}
    </li>
  );
}

function EditSlotForm({
  slot,
  options,
  onDone,
}: {
  slot: TrialSlotItemData;
  options: GeneratorOptions;
  onDone: () => void;
}) {
  const [pending, startTransition] = useTransition();
  const tz = slot.branch.timezone;
  const hasBookings = slot.bookedCount > 0;
  const p = `slot-${slot.id}`;
  const today = dateKeyInZone(new Date(), tz || DEFAULT_TIMEZONE);

  const { register, handleSubmit, setError, formState } = useForm<UpdateSlotFormValues, unknown, UpdateSlotInput>({
    resolver: zodResolver(updateSlotSchema),
    defaultValues: {
      slotId: slot.id,
      teacherId: slot.teacherId,
      roomId: slot.roomId,
      courseId: slot.courseId ?? "",
      kitTypeId: slot.kitTypeId ?? "",
      date: dateKeyInZone(slot.startsAt, tz),
      startTime: minutesToHHMM(minuteOfDayInZone(slot.startsAt, tz)),
      durationMinutes: Math.round((new Date(slot.endsAt).getTime() - new Date(slot.startsAt).getTime()) / 60_000),
      capacity: slot.capacity,
      isPublished: slot.isPublished,
    },
  });
  const errors = formState.errors;

  const rooms = options.rooms.filter((r) => r.branchId === slot.branchId);
  const teachers = options.teachers.filter((t) => t.branchIds.includes(slot.branchId) || t.id === slot.teacherId);
  // Keep the current values selectable even if they were deactivated since.
  const courses = options.courses.some((c) => c.id === slot.courseId) || !slot.courseId
    ? options.courses
    : [...options.courses, { id: slot.courseId, name: slot.course?.name ?? "Current course" }];
  const kitTypes = options.kitTypes.some((k) => k.id === slot.kitTypeId) || !slot.kitTypeId
    ? options.kitTypes
    : [...options.kitTypes, { id: slot.kitTypeId, name: slot.kitType?.name ?? "Current kit" }];

  const onSubmit = handleSubmit((values) =>
    startTransition(async () => {
      const result = await updateTrialSlotAction(values);
      if (!result.ok) {
        for (const [field, messages] of Object.entries(result.error.fieldErrors ?? {})) {
          if (messages?.[0]) setError(field as keyof UpdateSlotFormValues, { message: messages[0] });
        }
        toast.error(result.error.message);
        return;
      }
      toast.success("Slot updated.");
      onDone();
    }),
  );

  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-4 rounded-md border bg-muted/30 p-3">
      {hasBookings ? (
        <p className="text-muted-foreground">
          This slot has {slot.bookedCount} booking{slot.bookedCount === 1 ? "" : "s"}: time, teacher, room and kit type are
          locked. Reschedule the bookings to change them.
        </p>
      ) : (
        <LockableFields p={p} today={today} register={register} errors={errors} teachers={teachers} rooms={rooms} kitTypes={kitTypes} />
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Course" htmlFor={`${p}-courseId`}>
          <NativeSelect {...fieldA11y(`${p}-courseId`)} {...register("courseId")}>
            <option value="">Any course</option>
            {courses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label="Seats" htmlFor={`${p}-capacity`} error={errors.capacity?.message}>
          <Input
            type="number"
            min={Math.max(1, slot.bookedCount)}
            max={30}
            {...fieldA11y(`${p}-capacity`, errors.capacity?.message)}
            {...register("capacity", { setValueAs: toNumber })}
          />
        </Field>
      </div>

      <label className="flex items-center gap-2">
        <input type="checkbox" className="size-4 accent-primary" {...register("isPublished")} />
        Published (bookable on the website)
      </label>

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

function LockableFields({
  p,
  today,
  register,
  errors,
  teachers,
  rooms,
  kitTypes,
}: {
  p: string;
  today: string;
  register: UseFormRegister<UpdateSlotFormValues>;
  errors: FieldErrors<UpdateSlotFormValues>;
  teachers: GeneratorOptions["teachers"];
  rooms: GeneratorOptions["rooms"];
  kitTypes: GeneratorOptions["kitTypes"];
}) {
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Date" htmlFor={`${p}-date`} error={errors.date?.message}>
          <Input type="date" min={today} {...fieldA11y(`${p}-date`, errors.date?.message)} {...register("date")} />
        </Field>
        <Field label="Start" htmlFor={`${p}-startTime`} error={errors.startTime?.message}>
          <Input
            type="time"
            step={300}
            {...fieldA11y(`${p}-startTime`, errors.startTime?.message)}
            {...register("startTime")}
          />
        </Field>
        <Field label="Length (min)" htmlFor={`${p}-durationMinutes`} error={errors.durationMinutes?.message}>
          <Input
            type="number"
            min={30}
            max={180}
            step={15}
            {...fieldA11y(`${p}-durationMinutes`, errors.durationMinutes?.message)}
            {...register("durationMinutes", { setValueAs: toNumber })}
          />
        </Field>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Teacher" htmlFor={`${p}-teacherId`} error={errors.teacherId?.message}>
          <NativeSelect {...fieldA11y(`${p}-teacherId`, errors.teacherId?.message)} {...register("teacherId")}>
            {teachers.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label="Room" htmlFor={`${p}-roomId`} error={errors.roomId?.message}>
          <NativeSelect {...fieldA11y(`${p}-roomId`, errors.roomId?.message)} {...register("roomId")}>
            {rooms.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name} (cap {r.capacity})
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label="Kit type" htmlFor={`${p}-kitTypeId`} error={errors.kitTypeId?.message}>
          <NativeSelect {...fieldA11y(`${p}-kitTypeId`, errors.kitTypeId?.message)} {...register("kitTypeId")}>
            <option value="">No kit reservation</option>
            {kitTypes.map((k) => (
              <option key={k.id} value={k.id}>
                {k.name}
              </option>
            ))}
          </NativeSelect>
        </Field>
      </div>
    </>
  );
}
