"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { useFieldArray, useForm, type FieldPath } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { createBatchAction } from "@/lib/actions/batch.actions";
import { DAY_LABELS, hhmmToMinutes } from "@/lib/constants/operations";
import { addDaysToKey, dateKeyInZone, DEFAULT_TIMEZONE, minutesToHHMM } from "@/lib/utils/dates";
import { createBatchSchema, type CreateBatchFormValues, type CreateBatchInput } from "@/lib/validations/batch";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, fieldA11y } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";

export interface BatchFormOptions {
  branches: { id: string; name: string }[];
  rooms: { id: string; name: string; branchId: string; capacity: number }[];
  teachers: { id: string; name: string; branchIds: string[] }[];
  courses: { id: string; name: string; sessionDurationMinutes: number; totalSessions: number | null }[];
}

const toNumber = (v: unknown) => (v === "" || v === null || v === undefined ? undefined : Number(v));

export function BatchForm({ options }: { options: BatchFormOptions }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const today = dateKeyInZone(new Date(), DEFAULT_TIMEZONE);

  const { register, control, handleSubmit, watch, setValue, getValues, setError, formState } = useForm<
    CreateBatchFormValues,
    unknown,
    CreateBatchInput
  >({
    resolver: zodResolver(createBatchSchema),
    defaultValues: {
      branchId: options.branches.length === 1 ? options.branches[0]!.id : "",
      courseId: "",
      primaryTeacherId: "",
      defaultRoomId: "",
      name: "",
      capacity: 8,
      startDate: addDaysToKey(today, 7),
      endDate: "",
      schedules: [{ dayOfWeek: 6, startTime: "09:00", endTime: "10:30", roomId: "" }],
      generateWeeks: 8,
    },
  });
  const { fields, append, remove } = useFieldArray({ control, name: "schedules" });
  const errors = formState.errors;
  const branchId = watch("branchId");

  const rooms = options.rooms.filter((r) => r.branchId === branchId);
  const teachers = options.teachers.filter((t) => t.branchIds.includes(branchId));

  // Pre-fill session length from the course when a course is picked.
  const onCourseChange = (courseId: string) => {
    const course = options.courses.find((c) => c.id === courseId);
    if (!course) return;
    getValues("schedules").forEach((s, i) => {
      setValue(`schedules.${i}.endTime`, minutesToHHMM(Math.min(hhmmToMinutes(s.startTime) + course.sessionDurationMinutes, 1439)));
    });
    if (!getValues("name")) setValue("name", `${course.name} — ${new Date().getFullYear()}`);
  };

  const onSubmit = handleSubmit((values) =>
    startTransition(async () => {
      const result = await createBatchAction(values);
      if (!result.ok) {
        for (const [field, messages] of Object.entries(result.error.fieldErrors ?? {})) {
          if (messages?.[0]) setError(field as FieldPath<CreateBatchFormValues>, { message: messages[0] });
        }
        toast.error(result.error.message);
        return;
      }
      const { created, conflicts, code } = result.data;
      toast.success(`Batch ${code} created with ${created} session${created === 1 ? "" : "s"}`);
      if (conflicts.length) toast.warning(`${conflicts.length} time(s) skipped because of clashes — see the batch page.`);
      router.push(`/classes/${result.data.batchId}`);
    }),
  );

  return (
    <form onSubmit={onSubmit} noValidate className="grid max-w-3xl gap-6">
      <Card>
        <CardHeader>
          <CardTitle>Batch</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-5">
          <div className="grid gap-5 sm:grid-cols-2">
            <Field label="Branch" htmlFor="branchId" error={errors.branchId?.message}>
              <NativeSelect {...fieldA11y("branchId", errors.branchId?.message)} {...register("branchId")}>
                <option value="">Select branch</option>
                {options.branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field label="Course" htmlFor="courseId" error={errors.courseId?.message}>
              <NativeSelect
                {...fieldA11y("courseId", errors.courseId?.message)}
                {...register("courseId", { onChange: (e) => onCourseChange(e.target.value) })}
              >
                <option value="">Select course</option>
                {options.courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                    {c.totalSessions ? ` (${c.totalSessions} sessions)` : ""}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          </div>
          <Field label="Batch name" htmlFor="name" error={errors.name?.message}>
            <Input placeholder="e.g. Python 1 — Saturday morning" {...fieldA11y("name", errors.name?.message)} {...register("name")} />
          </Field>
          <div className="grid gap-5 sm:grid-cols-3">
            <Field label="Teacher" htmlFor="primaryTeacherId" error={errors.primaryTeacherId?.message}>
              <NativeSelect disabled={!branchId} {...fieldA11y("primaryTeacherId", errors.primaryTeacherId?.message)} {...register("primaryTeacherId")}>
                <option value="">Select teacher</option>
                {teachers.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field label="Room" htmlFor="defaultRoomId" error={errors.defaultRoomId?.message}>
              <NativeSelect disabled={!branchId} {...fieldA11y("defaultRoomId", errors.defaultRoomId?.message)} {...register("defaultRoomId")}>
                <option value="">Select room</option>
                {rooms.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name} (cap {r.capacity})
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field label="Capacity" htmlFor="capacity" error={errors.capacity?.message}>
              <Input type="number" min={1} max={30} {...fieldA11y("capacity", errors.capacity?.message)} {...register("capacity", { setValueAs: toNumber })} />
            </Field>
          </div>
          <div className="grid gap-5 sm:grid-cols-3">
            <Field label="Start date" htmlFor="startDate" error={errors.startDate?.message}>
              <Input type="date" {...fieldA11y("startDate", errors.startDate?.message)} {...register("startDate")} />
            </Field>
            <Field label="End date" htmlFor="endDate" error={errors.endDate?.message} hint="Optional">
              <Input type="date" {...fieldA11y("endDate", errors.endDate?.message)} {...register("endDate")} />
            </Field>
            <Field label="Generate ahead" htmlFor="generateWeeks" hint="Weeks of sessions to create now">
              <NativeSelect {...fieldA11y("generateWeeks")} {...register("generateWeeks", { setValueAs: toNumber })}>
                {[0, 4, 8, 12, 16].map((w) => (
                  <option key={w} value={w}>
                    {w === 0 ? "Don't generate yet" : `${w} weeks`}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Weekly schedule</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3">
          {errors.schedules?.root?.message || errors.schedules?.message ? (
            <p role="alert" className="text-sm text-destructive">
              {errors.schedules?.root?.message ?? errors.schedules?.message}
            </p>
          ) : null}
          {fields.map((f, i) => {
            const rowErrors = errors.schedules?.[i];
            return (
              <div key={f.id} className="grid grid-cols-2 items-end gap-3 rounded-lg border p-3 sm:grid-cols-[1fr_7rem_7rem_1fr_auto]">
                <Field label="Day" htmlFor={`schedules.${i}.dayOfWeek`}>
                  <NativeSelect id={`schedules.${i}.dayOfWeek`} {...register(`schedules.${i}.dayOfWeek`, { setValueAs: toNumber })}>
                    {DAY_LABELS.map((d, idx) => (
                      <option key={d} value={idx}>
                        {d}
                      </option>
                    ))}
                  </NativeSelect>
                </Field>
                <Field label="Start" htmlFor={`schedules.${i}.startTime`} error={rowErrors?.startTime?.message}>
                  <Input type="time" id={`schedules.${i}.startTime`} {...register(`schedules.${i}.startTime`)} />
                </Field>
                <Field label="End" htmlFor={`schedules.${i}.endTime`} error={rowErrors?.endTime?.message}>
                  <Input type="time" id={`schedules.${i}.endTime`} {...register(`schedules.${i}.endTime`)} />
                </Field>
                <Field label="Room" htmlFor={`schedules.${i}.roomId`}>
                  <NativeSelect id={`schedules.${i}.roomId`} {...register(`schedules.${i}.roomId`)}>
                    <option value="">Batch room</option>
                    {rooms.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </NativeSelect>
                </Field>
                <Button type="button" variant="ghost" size="icon" aria-label="Remove time" disabled={fields.length === 1} onClick={() => remove(i)}>
                  <Trash2 />
                </Button>
              </div>
            );
          })}
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="justify-self-start"
            disabled={fields.length >= 7}
            onClick={() => {
              const last = getValues("schedules").at(-1);
              append({ dayOfWeek: 3, startTime: last?.startTime ?? "15:00", endTime: last?.endTime ?? "16:30", roomId: "" });
            }}
          >
            <Plus /> Add weekly time
          </Button>
        </CardContent>
        <CardFooter>
          <Button type="submit" disabled={pending}>
            {pending ? <Loader2 className="animate-spin" /> : null} Create batch
          </Button>
        </CardFooter>
      </Card>
    </form>
  );
}
