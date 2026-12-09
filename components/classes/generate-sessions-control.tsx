"use client";

import { useState, useTransition } from "react";
import { CalendarPlus, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { generateSessionsAction } from "@/lib/actions/batch.actions";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";

const fmt = new Intl.DateTimeFormat("en-GB", {
  weekday: "short",
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Asia/Jakarta",
});

export function GenerateSessionsControl({ batchId }: { batchId: string }) {
  const [weeks, setWeeks] = useState(8);
  const [conflicts, setConflicts] = useState<{ startsAt: string; reason: string }[]>([]);
  const [pending, startTransition] = useTransition();

  const generate = () =>
    startTransition(async () => {
      const result = await generateSessionsAction({ batchId, weeks });
      if (!result.ok) {
        toast.error(result.error.message);
        return;
      }
      setConflicts(result.data.conflicts);
      toast.success(
        result.data.created
          ? `Created ${result.data.created} session${result.data.created === 1 ? "" : "s"}`
          : "Already scheduled up to that date",
      );
    });

  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <div className="w-32">
          <NativeSelect value={weeks} onChange={(e) => setWeeks(Number(e.target.value))} aria-label="Weeks ahead">
            {[2, 4, 8, 12, 16, 26].map((w) => (
              <option key={w} value={w}>
                {w} weeks
              </option>
            ))}
          </NativeSelect>
        </div>
        <Button size="sm" variant="outline" disabled={pending} onClick={generate}>
          {pending ? <Loader2 className="animate-spin" /> : <CalendarPlus />} Generate sessions
        </Button>
      </div>
      {conflicts.length > 0 ? (
        <div className="rounded-md border border-warning/40 bg-warning/10 p-3 text-sm">
          <p className="font-medium">Skipped {conflicts.length} time(s):</p>
          <ul className="mt-1 grid gap-0.5 text-muted-foreground">
            {conflicts.slice(0, 8).map((c) => (
              <li key={c.startsAt + c.reason}>
                {fmt.format(new Date(c.startsAt))} — {c.reason}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
