"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useForm, type FieldPath } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { ListTree, Loader2, Pencil, Plus } from "lucide-react";
import { toast } from "sonner";
import { saveCourseAction } from "@/lib/actions/settings.actions";
import { COURSE_TRACK_LABEL, COURSE_TRACKS } from "@/lib/constants/settings";
import { courseSchema, type CourseFormValues, type CourseInput } from "@/lib/validations/settings";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, fieldA11y } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";

export interface CourseRow {
  id: string;
  code: string;
  slug: string;
  name: string;
  description: string;
  track: (typeof COURSE_TRACKS)[number];
  level: number;
  minAge: number;
  maxAge: number;
  sessionDurationMinutes: number;
  totalSessions: number | null;
  requiredKitTypeId: string;
  kitName: string | null;
  isTrialAvailable: boolean;
  isActive: boolean;
  modules: number;
  batches: number;
  plans: number;
}

type KitOption = { id: string; label: string };
const num = (v: unknown) => (v === "" || v === null || v === undefined ? undefined : Number(v));

export function CourseEditor({ courses, kitTypes }: { courses: CourseRow[]; kitTypes: KitOption[] }) {
  const [editing, setEditing] = useState<string | "new" | null>(courses.length === 0 ? "new" : null);

  return (
    <div className="grid max-w-4xl gap-4">
      {editing === "new" ? (
        <CourseForm kitTypes={kitTypes} onDone={() => setEditing(null)} />
      ) : (
        <Button className="justify-self-start" onClick={() => setEditing("new")}>
          <Plus /> New course
        </Button>
      )}
      {courses.map((c) =>
        editing === c.id ? (
          <CourseForm key={c.id} course={c} kitTypes={kitTypes} onDone={() => setEditing(null)} />
        ) : (
          <Card key={c.id} className={c.isActive ? "py-4" : "py-4 opacity-60"}>
            <CardContent className="flex flex-wrap items-start justify-between gap-3 px-4">
              <div className="grid min-w-0 gap-1 text-sm">
                <p className="flex flex-wrap items-center gap-2 font-semibold">
                  <span className="font-mono">{c.code}</span> {c.name}
                  <Badge variant="outline">{COURSE_TRACK_LABEL[c.track]}</Badge>
                  {!c.isActive ? <Badge variant="outline">Inactive</Badge> : null}
                  {c.isActive && c.isTrialAvailable ? <Badge variant="success">Free trial</Badge> : null}
                </p>
                <p className="text-muted-foreground">
                  Level {c.level} · age {c.minAge}–{c.maxAge} · {c.sessionDurationMinutes} min per session ·{" "}
                  {c.totalSessions ? `${c.totalSessions} lessons in ${c.modules} module(s)` : "no curriculum yet"}
                  {c.kitName ? ` · needs ${c.kitName}` : ""}
                </p>
                {c.description ? <p className="line-clamp-2 max-w-2xl text-muted-foreground">{c.description}</p> : null}
                <p className="text-xs text-muted-foreground">
                  /{c.slug} · {c.batches} batch(es) · {c.plans} billing plan(s)
                </p>
              </div>
              <div className="flex gap-2">
                <Button asChild size="sm" variant="outline">
                  <Link href={`/settings/courses/${c.id}`}>
                    <ListTree /> Curriculum
                  </Link>
                </Button>
                <Button size="sm" variant="outline" onClick={() => setEditing(c.id)}>
                  <Pencil /> Edit
                </Button>
              </div>
            </CardContent>
          </Card>
        ),
      )}
    </div>
  );
}

function CourseForm({ course, kitTypes, onDone }: { course?: CourseRow; kitTypes: KitOption[]; onDone: () => void }) {
  const [pending, startTransition] = useTransition();
  const { register, handleSubmit, setError, formState } = useForm<CourseFormValues, unknown, CourseInput>({
    resolver: zodResolver(courseSchema),
    defaultValues: course
      ? {
          courseId: course.id,
          name: course.name,
          slug: course.slug,
          description: course.description,
          track: course.track,
          level: course.level,
          minAge: course.minAge,
          maxAge: course.maxAge,
          sessionDurationMinutes: course.sessionDurationMinutes,
          requiredKitTypeId: course.requiredKitTypeId,
          isTrialAvailable: course.isTrialAvailable,
          isActive: course.isActive,
        }
      : {
          code: "",
          name: "",
          slug: "",
          description: "",
          track: "ROBOTICS",
          level: 1,
          minAge: 7,
          maxAge: 12,
          sessionDurationMinutes: 90,
          requiredKitTypeId: "",
          isTrialAvailable: true,
          isActive: true,
        },
  });
  const errors = formState.errors;

  const onSubmit = handleSubmit((values) =>
    startTransition(async () => {
      const result = await saveCourseAction(values);
      if (!result.ok) {
        for (const [field, messages] of Object.entries(result.error.fieldErrors ?? {})) {
          if (messages?.[0]) setError(field as FieldPath<CourseFormValues>, { message: messages[0] });
        }
        toast.error(result.error.message);
        return;
      }
      toast.success(course ? "Course updated" : "Course created — add its curriculum next");
      onDone();
    }),
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle>{course ? `Edit ${course.code}` : "New course"}</CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} noValidate className="grid gap-4">
          <div className="grid gap-4 sm:grid-cols-[9rem_1fr]">
            {course ? (
              <Field label="Code" htmlFor="code-ro" hint="Fixed: part of batch codes">
                <Input id="code-ro" value={course.code} disabled />
              </Field>
            ) : (
              <Field label="Code" htmlFor="code" error={errors.code?.message} hint="e.g. ROB-1, PY-2">
                <Input placeholder="ROB-1" {...fieldA11y("code", errors.code?.message)} {...register("code")} />
              </Field>
            )}
            <Field label="Course name" htmlFor="name" error={errors.name?.message}>
              <Input placeholder="LEGO SPIKE Robotics" {...fieldA11y("name", errors.name?.message)} {...register("name")} />
            </Field>
          </div>

          <Field label="Description" htmlFor="description" hint="Shown on the website and the free-trial form">
            <Textarea rows={3} {...fieldA11y("description")} {...register("description")} />
          </Field>

          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Track" htmlFor="track">
              <NativeSelect {...fieldA11y("track")} {...register("track")}>
                {COURSE_TRACKS.map((t) => (
                  <option key={t} value={t}>
                    {COURSE_TRACK_LABEL[t]}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field label="Level" htmlFor="level" error={errors.level?.message} hint="1 = beginner">
              <Input type="number" min={1} max={10} {...fieldA11y("level", errors.level?.message)} {...register("level", { setValueAs: num })} />
            </Field>
            <Field label="Session length (min)" htmlFor="sessionDurationMinutes" error={errors.sessionDurationMinutes?.message}>
              <Input
                type="number"
                min={15}
                step={15}
                {...fieldA11y("sessionDurationMinutes", errors.sessionDurationMinutes?.message)}
                {...register("sessionDurationMinutes", { setValueAs: num })}
              />
            </Field>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Minimum age" htmlFor="minAge" error={errors.minAge?.message}>
              <Input type="number" min={3} max={18} {...fieldA11y("minAge", errors.minAge?.message)} {...register("minAge", { setValueAs: num })} />
            </Field>
            <Field label="Maximum age" htmlFor="maxAge" error={errors.maxAge?.message}>
              <Input type="number" min={3} max={18} {...fieldA11y("maxAge", errors.maxAge?.message)} {...register("maxAge", { setValueAs: num })} />
            </Field>
            <Field label="Required kit" htmlFor="requiredKitTypeId" hint="Reserved for each student in a batch">
              <NativeSelect {...fieldA11y("requiredKitTypeId")} {...register("requiredKitTypeId")}>
                <option value="">None</option>
                {kitTypes.map((k) => (
                  <option key={k.id} value={k.id}>
                    {k.label}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          </div>

          <Field label="URL slug" htmlFor="slug" error={errors.slug?.message} hint="Leave empty to generate from the name">
            <Input placeholder="lego-spike-robotics" {...fieldA11y("slug", errors.slug?.message)} {...register("slug")} />
          </Field>

          <div className="grid gap-2 text-sm">
            <label className="flex items-center gap-2">
              <input type="checkbox" className="size-4 accent-[var(--primary)]" {...register("isTrialAvailable")} /> Offer a free trial (shown on the trial
              form)
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" className="size-4 accent-[var(--primary)]" {...register("isActive")} /> Active (offered on the website and for new
              batches)
            </label>
          </div>

          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onDone}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? <Loader2 className="animate-spin" /> : null} Save
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
