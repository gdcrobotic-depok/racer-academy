"use client";

import { useState, useTransition } from "react";
import { Copy, Loader2, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { saveAvailabilityAction } from "@/lib/actions/settings.actions";
import { saveOwnAvailabilityAction } from "@/lib/actions/teacher.actions";
import { DAY_LABELS, hhmmToMinutes } from "@/lib/constants/operations";
import { crossBranchOverlaps } from "@/lib/services/operations/teacher-schedule";
import { availabilitySchema } from "@/lib/validations/settings";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

interface Window {
  dayOfWeek: number;
  startTime: string;
  endTime: string;
}

/** Visual day order Monday → Sunday (RACER runs weekend classes). */
const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0];
const DAY_START = 7 * 60;
const DAY_END = 21 * 60;

interface Props {
  teacherId: string;
  branchId: string;
  initial: Window[];
  /** The teacher's windows at other branches (read-only; a teacher can't be in two places). */
  others?: (Window & { branchCode: string })[];
  /** "branch": a manager editing (settings); "self": the teacher editing their own (teach area). */
  scope?: "branch" | "self";
}

export function AvailabilityEditor({ teacherId, branchId, initial, others = [], scope = "branch" }: Props) {
  const [windows, setWindows] = useState<Window[]>(initial);
  const [errors, setErrors] = useState<Record<number, string>>({});
  const [pending, startTransition] = useTransition();
  const dirty = JSON.stringify(windows) !== JSON.stringify(initial);

  const update = (i: number, patch: Partial<Window>) => setWindows((ws) => ws.map((w, j) => (j === i ? { ...w, ...patch } : w)));
  const add = (dayOfWeek: number) => setWindows((ws) => [...ws, { dayOfWeek, startTime: "14:00", endTime: "17:00" }]);
  const copyToWeekdays = (dayOfWeek: number) =>
    setWindows((ws) => {
      const source = ws.filter((w) => w.dayOfWeek === dayOfWeek);
      const others = ws.filter((w) => w.dayOfWeek === dayOfWeek || w.dayOfWeek === 0 || w.dayOfWeek === 6);
      const copies = [1, 2, 3, 4, 5].filter((d) => d !== dayOfWeek).flatMap((d) => source.map((s) => ({ ...s, dayOfWeek: d })));
      return [...others, ...copies];
    });

  const save = () => {
    // Validate here first: server field errors are flattened and lose the row index.
    const check = availabilitySchema.safeParse({ teacherId, branchId, windows });
    if (!check.success) {
      const rowErrors: Record<number, string> = {};
      for (const issue of check.error.issues) {
        if (issue.path[0] === "windows" && typeof issue.path[1] === "number") rowErrors[issue.path[1]] ??= issue.message;
      }
      setErrors(rowErrors);
      toast.error("Fix the highlighted times");
      return;
    }
    const clashes = crossBranchOverlaps(windows, others);
    if (clashes.length > 0) {
      setErrors(
        Object.fromEntries(clashes.map((c) => [c.index, `Overlaps ${c.branchCode} ${c.other.startTime}–${c.other.endTime}`])),
      );
      toast.error("A teacher can only be at one branch at a time");
      return;
    }
    startTransition(async () => {
      const payload = { teacherId, branchId, windows };
      const result = scope === "self" ? await saveOwnAvailabilityAction(payload) : await saveAvailabilityAction(payload);
      if (!result.ok) {
        toast.error(result.error.message);
        return;
      }
      setErrors({});
      toast.success(`Saved ${result.data.windows} weekly time(s)`);
    });
  };

  return (
    <Card className="max-w-3xl">
      <CardContent className="grid gap-1">
        {DAY_ORDER.map((day) => {
          const rows = windows.map((w, i) => ({ w, i })).filter(({ w }) => w.dayOfWeek === day);
          const elsewhere = others.filter((o) => o.dayOfWeek === day);
          return (
            <div key={day} className="grid gap-2 border-b py-3 last:border-0 sm:grid-cols-[7rem_1fr]">
              <div className="flex items-center justify-between gap-2 sm:block">
                <p className="text-sm font-medium">{DAY_LABELS[day]}</p>
                {/* Mini timeline 07:00–21:00 */}
                <div className="relative mt-1 h-1.5 w-full rounded-full bg-muted sm:w-24" aria-hidden>
                  {elsewhere.map((o, k) => {
                    const s = Math.max(hhmmToMinutes(o.startTime), DAY_START);
                    const e = Math.min(hhmmToMinutes(o.endTime), DAY_END);
                    if (e <= s) return null;
                    return (
                      <span
                        key={`o${k}`}
                        className="absolute inset-y-0 rounded-full bg-muted-foreground/40"
                        style={{ left: `${((s - DAY_START) / (DAY_END - DAY_START)) * 100}%`, width: `${((e - s) / (DAY_END - DAY_START)) * 100}%` }}
                      />
                    );
                  })}
                  {rows.map(({ w, i }) => {
                    const s = Math.max(hhmmToMinutes(w.startTime), DAY_START);
                    const e = Math.min(hhmmToMinutes(w.endTime), DAY_END);
                    if (e <= s) return null;
                    return (
                      <span
                        key={i}
                        className="absolute inset-y-0 rounded-full bg-primary"
                        style={{ left: `${((s - DAY_START) / (DAY_END - DAY_START)) * 100}%`, width: `${((e - s) / (DAY_END - DAY_START)) * 100}%` }}
                      />
                    );
                  })}
                </div>
              </div>
              <div className="grid gap-2">
                {rows.length === 0 ? <p className="text-sm text-muted-foreground">Not available</p> : null}
                {elsewhere.length > 0 ? (
                  <p className="text-xs text-muted-foreground">
                    Already at {elsewhere.map((o) => `${o.branchCode} ${o.startTime}–${o.endTime}`).join(", ")}
                  </p>
                ) : null}
                {rows.map(({ w, i }) => (
                  <div key={i} className="grid gap-1">
                    <div className="flex items-center gap-2">
                      <Input type="time" value={w.startTime} onChange={(e) => update(i, { startTime: e.target.value })} aria-label={`${DAY_LABELS[day]} start`} className="h-8 w-32" aria-invalid={errors[i] ? true : undefined} />
                      <span className="text-muted-foreground">–</span>
                      <Input type="time" value={w.endTime} onChange={(e) => update(i, { endTime: e.target.value })} aria-label={`${DAY_LABELS[day]} end`} className="h-8 w-32" aria-invalid={errors[i] ? true : undefined} />
                      <Button type="button" variant="ghost" size="icon" aria-label="Remove time" onClick={() => setWindows((ws) => ws.filter((_, j) => j !== i))}>
                        <Trash2 />
                      </Button>
                    </div>
                    {errors[i] ? <p className="text-xs text-destructive">{errors[i]}</p> : null}
                  </div>
                ))}
                <div className="flex gap-1">
                  <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={() => add(day)}>
                    <Plus /> Add time
                  </Button>
                  {rows.length > 0 && day >= 1 && day <= 5 ? (
                    <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={() => copyToWeekdays(day)}>
                      <Copy /> Copy to Mon–Fri
                    </Button>
                  ) : null}
                </div>
              </div>
            </div>
          );
        })}
      </CardContent>
      <CardFooter className="justify-between gap-2">
        <p className="text-xs text-muted-foreground">Existing trial slots are not changed; generate new slots after saving.</p>
        <div className="flex gap-2">
          {dirty ? (
            <Button variant="ghost" onClick={() => setWindows(initial)}>
              Undo changes
            </Button>
          ) : null}
          <Button onClick={save} disabled={pending || !dirty}>
            {pending ? <Loader2 className="animate-spin" /> : null} Save availability
          </Button>
        </div>
      </CardFooter>
    </Card>
  );
}
