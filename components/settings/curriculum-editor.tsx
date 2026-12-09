"use client";

import { useState, useTransition } from "react";
import { ArrowDown, ArrowUp, ExternalLink, Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import {
  deleteCurriculumItemAction,
  moveCurriculumItemAction,
  saveCourseModuleAction,
  saveLessonAction,
} from "@/lib/actions/settings.actions";
import type { ActionResult } from "@/lib/utils/action-result";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

export interface CurriculumLesson {
  id: string;
  title: string;
  objectives: string;
  contentUrl: string;
  durationMinutes: number;
  /** Progress records + scheduled sessions: such lessons can be edited but not deleted. */
  usage: number;
}

export interface CurriculumModule {
  id: string;
  title: string;
  description: string;
  lessons: CurriculumLesson[];
}

type Editing = { kind: "module"; id: string | "new" } | { kind: "lesson"; moduleId: string; id: string | "new" } | null;

function useRun() {
  const [pending, startTransition] = useTransition();
  const run = (fn: () => Promise<ActionResult<unknown>>, success?: string, after?: () => void) =>
    startTransition(async () => {
      const result = await fn();
      if (!result.ok) {
        const first = Object.values(result.error.fieldErrors ?? {}).find((m) => m?.[0])?.[0];
        toast.error(first ? `${result.error.message}: ${first}` : result.error.message);
        return;
      }
      if (success) toast.success(success);
      after?.();
    });
  return { pending, run };
}

export function CurriculumEditor({
  courseId,
  modules,
  defaultDuration,
}: {
  courseId: string;
  modules: CurriculumModule[];
  defaultDuration: number;
}) {
  const [editing, setEditing] = useState<Editing>(modules.length === 0 ? { kind: "module", id: "new" } : null);
  const { pending, run } = useRun();
  const done = () => setEditing(null);

  const move = (kind: "module" | "lesson", id: string, direction: "up" | "down") => run(() => moveCurriculumItemAction({ kind, id, direction }));
  const remove = (kind: "module" | "lesson", id: string, label: string) => {
    if (!window.confirm(`Delete ${kind} "${label}"?`)) return;
    run(() => deleteCurriculumItemAction({ kind, id }), `${kind === "module" ? "Module" : "Lesson"} deleted`);
  };

  return (
    <div className="grid max-w-4xl gap-4">
      {modules.map((m, mi) => (
        <Card key={m.id} className="gap-3 py-4">
          <CardHeader className="px-4">
            {editing?.kind === "module" && editing.id === m.id ? (
              <ModuleForm courseId={courseId} module={m} onDone={done} />
            ) : (
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-semibold">
                    <span className="mr-2 text-muted-foreground">Module {mi + 1}</span>
                    {m.title}
                  </p>
                  {m.description ? <p className="text-sm text-muted-foreground">{m.description}</p> : null}
                </div>
                <div className="flex gap-1">
                  <Button size="icon" variant="ghost" aria-label="Move module up" disabled={pending || mi === 0} onClick={() => move("module", m.id, "up")}>
                    <ArrowUp />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label="Move module down"
                    disabled={pending || mi === modules.length - 1}
                    onClick={() => move("module", m.id, "down")}
                  >
                    <ArrowDown />
                  </Button>
                  <Button size="icon" variant="ghost" aria-label="Edit module" onClick={() => setEditing({ kind: "module", id: m.id })}>
                    <Pencil />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label="Delete module"
                    title={m.lessons.length ? "Delete or move its lessons first" : undefined}
                    disabled={pending || m.lessons.length > 0}
                    onClick={() => remove("module", m.id, m.title)}
                  >
                    <Trash2 />
                  </Button>
                </div>
              </div>
            )}
          </CardHeader>
          <CardContent className="grid gap-2 px-4">
            {m.lessons.length === 0 ? <p className="text-sm text-muted-foreground">No lessons yet.</p> : null}
            <ol className="grid gap-2">
              {m.lessons.map((l, li) =>
                editing?.kind === "lesson" && editing.id === l.id ? (
                  <li key={l.id}>
                    <LessonForm moduleId={m.id} lesson={l} defaultDuration={defaultDuration} onDone={done} />
                  </li>
                ) : (
                  <li key={l.id} className="flex flex-wrap items-start justify-between gap-2 rounded-md border bg-card px-3 py-2">
                    <div className="min-w-0 text-sm">
                      <p className="font-medium">
                        <span className="mr-2 tabular-nums text-muted-foreground">
                          {mi + 1}.{li + 1}
                        </span>
                        {l.title}
                        <span className="ml-2 text-xs font-normal text-muted-foreground">{l.durationMinutes} min</span>
                        {l.usage ? (
                          <Badge variant="outline" className="ml-2">
                            in use
                          </Badge>
                        ) : null}
                      </p>
                      {l.objectives ? <p className="whitespace-pre-line text-muted-foreground">{l.objectives}</p> : null}
                      {l.contentUrl ? (
                        <a href={l.contentUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-primary hover:underline">
                          Teaching material <ExternalLink className="size-3" />
                        </a>
                      ) : null}
                    </div>
                    <div className="flex gap-1">
                      <Button size="icon" variant="ghost" aria-label="Move lesson up" disabled={pending || li === 0} onClick={() => move("lesson", l.id, "up")}>
                        <ArrowUp />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label="Move lesson down"
                        disabled={pending || li === m.lessons.length - 1}
                        onClick={() => move("lesson", l.id, "down")}
                      >
                        <ArrowDown />
                      </Button>
                      <Button size="icon" variant="ghost" aria-label="Edit lesson" onClick={() => setEditing({ kind: "lesson", moduleId: m.id, id: l.id })}>
                        <Pencil />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label="Delete lesson"
                        title={l.usage ? "Students have progress or sessions use it" : undefined}
                        disabled={pending || l.usage > 0}
                        onClick={() => remove("lesson", l.id, l.title)}
                      >
                        <Trash2 />
                      </Button>
                    </div>
                  </li>
                ),
              )}
            </ol>
            {editing?.kind === "lesson" && editing.moduleId === m.id && editing.id === "new" ? (
              <LessonForm moduleId={m.id} defaultDuration={defaultDuration} onDone={done} />
            ) : (
              <Button size="sm" variant="ghost" className="justify-self-start" onClick={() => setEditing({ kind: "lesson", moduleId: m.id, id: "new" })}>
                <Plus /> Add lesson
              </Button>
            )}
          </CardContent>
        </Card>
      ))}

      {editing?.kind === "module" && editing.id === "new" ? (
        <Card className="py-4">
          <CardContent className="px-4">
            <ModuleForm courseId={courseId} onDone={done} />
          </CardContent>
        </Card>
      ) : (
        <Button variant="outline" className="justify-self-start" onClick={() => setEditing({ kind: "module", id: "new" })}>
          <Plus /> Add module
        </Button>
      )}
    </div>
  );
}

function ModuleForm({ courseId, module, onDone }: { courseId: string; module?: CurriculumModule; onDone: () => void }) {
  const { pending, run } = useRun();
  const [title, setTitle] = useState(module?.title ?? "");
  const [description, setDescription] = useState(module?.description ?? "");

  return (
    <form
      className="grid gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => saveCourseModuleAction({ courseId, moduleId: module?.id ?? "", title, description }), module ? "Module updated" : "Module added", onDone);
      }}
    >
      <Field label={module ? "Module title" : "New module"} htmlFor={`module-title-${module?.id ?? "new"}`}>
        <Input id={`module-title-${module?.id ?? "new"}`} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Getting started with sensors" autoFocus />
      </Field>
      <Field label="Description" htmlFor={`module-desc-${module?.id ?? "new"}`} hint="Optional">
        <Textarea id={`module-desc-${module?.id ?? "new"}`} rows={2} value={description} onChange={(e) => setDescription(e.target.value)} />
      </Field>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending}>
          {pending ? <Loader2 className="animate-spin" /> : null} Save module
        </Button>
      </div>
    </form>
  );
}

function LessonForm({
  moduleId,
  lesson,
  defaultDuration,
  onDone,
}: {
  moduleId: string;
  lesson?: CurriculumLesson;
  defaultDuration: number;
  onDone: () => void;
}) {
  const { pending, run } = useRun();
  const [title, setTitle] = useState(lesson?.title ?? "");
  const [objectives, setObjectives] = useState(lesson?.objectives ?? "");
  const [contentUrl, setContentUrl] = useState(lesson?.contentUrl ?? "");
  const [duration, setDuration] = useState(String(lesson?.durationMinutes ?? defaultDuration));
  const key = lesson?.id ?? `new-${moduleId}`;

  return (
    <form
      className="grid gap-3 rounded-md border bg-muted/30 p-3"
      onSubmit={(e) => {
        e.preventDefault();
        run(
          () =>
            saveLessonAction({
              moduleId,
              lessonId: lesson?.id ?? "",
              title,
              objectives,
              contentUrl,
              durationMinutes: Number(duration),
            }),
          lesson ? "Lesson updated" : "Lesson added",
          onDone,
        );
      }}
    >
      <div className="grid gap-3 sm:grid-cols-[1fr_8rem]">
        <Field label="Lesson title" htmlFor={`lesson-title-${key}`}>
          <Input id={`lesson-title-${key}`} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Build a line-following robot" autoFocus />
        </Field>
        <Field label="Minutes" htmlFor={`lesson-min-${key}`}>
          <Input id={`lesson-min-${key}`} type="number" min={15} step={15} value={duration} onChange={(e) => setDuration(e.target.value)} />
        </Field>
      </div>
      <Field label="Learning objectives" htmlFor={`lesson-obj-${key}`} hint="Optional, one per line">
        <Textarea id={`lesson-obj-${key}`} rows={3} value={objectives} onChange={(e) => setObjectives(e.target.value)} />
      </Field>
      <Field label="Teaching material link" htmlFor={`lesson-url-${key}`} hint="Optional: slides or teacher guide (https://…)">
        <Input id={`lesson-url-${key}`} type="url" value={contentUrl} onChange={(e) => setContentUrl(e.target.value)} />
      </Field>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending}>
          {pending ? <Loader2 className="animate-spin" /> : null} Save lesson
        </Button>
      </div>
    </form>
  );
}
