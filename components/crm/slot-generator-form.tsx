"use client";

import { useTransition } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2, Wand2 } from "lucide-react";
import { toast } from "sonner";
import { generateTrialSlotsAction } from "@/lib/actions/trial.actions";
import { addDaysToKey, dateKeyInZone, DEFAULT_TIMEZONE } from "@/lib/utils/dates";
import {
  generateSlotsSchema,
  type GenerateSlotsFormValues,
  type GenerateSlotsInput,
} from "@/lib/validations/trial";
import { Button } from "@/components/ui/button";
import { Field, fieldA11y } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";

export interface GeneratorOptions {
  branches: { id: string; name: string }[];
  rooms: { id: string; name: string; branchId: string; capacity: number }[];
  teachers: { id: string; name: string; branchIds: string[] }[];
  courses: { id: string; name: string }[];
  kitTypes: { id: string; name: string }[];
}

const optionalNumber = (v: unknown) => (v === "" || v === null || v === undefined ? undefined : Number(v));

export function SlotGeneratorForm({ options }: { options: GeneratorOptions }) {
  const [pending, startTransition] = useTransition();
  const today = dateKeyInZone(new Date(), DEFAULT_TIMEZONE);

  const { register, handleSubmit, watch, setError, formState } = useForm<
    GenerateSlotsFormValues,
    unknown,
    GenerateSlotsInput
  >({
    resolver: zodResolver(generateSlotsSchema),
    defaultValues: {
      branchId: options.branches.length === 1 ? options.branches[0]!.id : "",
      teacherId: "",
      roomId: "",
      courseId: "",
      kitTypeId: "",
      fromDate: addDaysToKey(today, 1),
      toDate: addDaysToKey(today, 14),
      durationMinutes: 60,
      breakMinutes: 15,
    },
  });
  const errors = formState.errors;
  const branchId = watch("branchId");

  const rooms = options.rooms.filter((r) => r.branchId === branchId);
  const teachers = options.teachers.filter((t) => t.branchIds.includes(branchId));

  const onSubmit = handleSubmit((values) =>
    startTransition(async () => {
      const result = await generateTrialSlotsAction(values);
      if (!result.ok) {
        for (const [field, messages] of Object.entries(result.error.fieldErrors ?? {})) {
          if (messages?.[0]) setError(field as keyof GenerateSlotsFormValues, { message: messages[0] });
        }
        toast.error(result.error.message);
        return;
      }
      const { created, skipped } = result.data;
      toast.success(
        created === 0
          ? "No new slots — the range is already covered or the teacher has no free time."
          : `Created ${created} slot${created === 1 ? "" : "s"}${skipped ? ` (${skipped} skipped: clashes)` : ""}.`,
      );
    }),
  );

  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-4">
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

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-1 2xl:grid-cols-2">
        <Field label="Teacher" htmlFor="teacherId" error={errors.teacherId?.message}>
          <NativeSelect disabled={!branchId} {...fieldA11y("teacherId", errors.teacherId?.message)} {...register("teacherId")}>
            <option value="">Select teacher</option>
            {teachers.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label="Room" htmlFor="roomId" error={errors.roomId?.message}>
          <NativeSelect disabled={!branchId} {...fieldA11y("roomId", errors.roomId?.message)} {...register("roomId")}>
            <option value="">Select room</option>
            {rooms.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name} (cap {r.capacity})
              </option>
            ))}
          </NativeSelect>
        </Field>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-1 2xl:grid-cols-2">
        <Field label="Course" htmlFor="courseId" hint="Empty = open to any course">
          <NativeSelect {...fieldA11y("courseId")} {...register("courseId")}>
            <option value="">Any course</option>
            {options.courses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label="Kit type" htmlFor="kitTypeId" error={errors.kitTypeId?.message} hint="Caps seats to free kits">
          <NativeSelect {...fieldA11y("kitTypeId", errors.kitTypeId?.message)} {...register("kitTypeId")}>
            <option value="">No kit reservation</option>
            {options.kitTypes.map((k) => (
              <option key={k.id} value={k.id}>
                {k.name}
              </option>
            ))}
          </NativeSelect>
        </Field>
      </div>

      <div className="grid grid-cols-2 gap-4">
        <Field label="From" htmlFor="fromDate" error={errors.fromDate?.message}>
          <Input type="date" min={today} {...fieldA11y("fromDate", errors.fromDate?.message)} {...register("fromDate")} />
        </Field>
        <Field label="To" htmlFor="toDate" error={errors.toDate?.message}>
          <Input type="date" min={today} {...fieldA11y("toDate", errors.toDate?.message)} {...register("toDate")} />
        </Field>
      </div>

      <div className="grid grid-cols-3 gap-4">
        <Field label="Length (min)" htmlFor="durationMinutes" error={errors.durationMinutes?.message}>
          <Input
            type="number"
            min={30}
            max={180}
            step={15}
            {...fieldA11y("durationMinutes", errors.durationMinutes?.message)}
            {...register("durationMinutes", { setValueAs: optionalNumber })}
          />
        </Field>
        <Field label="Break (min)" htmlFor="breakMinutes" error={errors.breakMinutes?.message}>
          <Input
            type="number"
            min={0}
            max={60}
            step={5}
            {...fieldA11y("breakMinutes", errors.breakMinutes?.message)}
            {...register("breakMinutes", { setValueAs: optionalNumber })}
          />
        </Field>
        <Field label="Seats" htmlFor="capacity" error={errors.capacity?.message}>
          <Input
            type="number"
            min={1}
            max={30}
            placeholder="Auto"
            {...fieldA11y("capacity", errors.capacity?.message)}
            {...register("capacity", { setValueAs: optionalNumber })}
          />
        </Field>
      </div>

      <Button type="submit" disabled={pending}>
        {pending ? <Loader2 className="animate-spin" /> : <Wand2 />}
        Generate slots
      </Button>
    </form>
  );
}
