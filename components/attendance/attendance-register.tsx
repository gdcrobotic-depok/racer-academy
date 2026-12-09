"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { CheckCheck, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { saveAttendanceRegisterAction } from "@/lib/actions/people.actions";
import { ATTENDANCE_LABEL, ATTENDANCE_STATUSES, SESSION_STATUS_LABEL, type AttendanceStatusValue } from "@/lib/constants/operations";
import type { SessionView } from "@/lib/services/operations/attendance.service";
import { formatTime } from "@/lib/utils/dates";
import { cn } from "@/lib/utils/cn";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";

const TONE: Record<AttendanceStatusValue, string> = {
  PRESENT: "border-success bg-success/15 text-foreground",
  LATE: "border-warning bg-warning/20 text-foreground",
  ABSENT: "border-destructive bg-destructive/10 text-foreground",
  EXCUSED: "border-info bg-info/15 text-foreground",
};

/** One class session: mark every student, then save (and optionally close the session). */
export function AttendanceRegister({ session }: { session: SessionView }) {
  const initial = Object.fromEntries(session.roster.map((r) => [r.studentId, r.status as AttendanceStatusValue | null]));
  const [marks, setMarks] = useState<Record<string, AttendanceStatusValue | null>>(initial);
  const [pending, startTransition] = useTransition();
  const tz = session.timeZone;
  const completed = session.status === "COMPLETED";
  const started = new Date(session.startsAt).getTime() <= Date.now() + 30 * 60_000;
  const dirty = session.roster.some((r) => marks[r.studentId] !== initial[r.studentId]);
  const unmarked = session.roster.filter((r) => !marks[r.studentId]).length;

  const save = (complete: boolean) => {
    const entries = session.roster.flatMap((r) => (marks[r.studentId] ? [{ studentId: r.studentId, status: marks[r.studentId]! }] : []));
    if (entries.length === 0) {
      toast.error("Mark at least one student first");
      return;
    }
    if (complete && unmarked > 0 && !window.confirm(`${unmarked} unmarked student(s) will be recorded as absent. Close the session?`)) return;
    startTransition(async () => {
      const result = await saveAttendanceRegisterAction({ sessionId: session.id, entries, complete });
      if (!result.ok) {
        toast.error(result.error.message);
        return;
      }
      toast.success(
        result.data.completed
          ? `Session closed · ${result.data.attended} present, ${result.data.absent} absent${result.data.badgesAwarded ? ` · ${result.data.badgesAwarded} badge(s)` : ""}`
          : "Attendance saved",
      );
    });
  };

  return (
    <Card className="gap-3 py-4">
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2 px-4">
        <div>
          <p className="font-semibold">
            <span className="tabular-nums">
              {formatTime(session.startsAt, tz)}–{formatTime(session.endsAt, tz)}
            </span>{" "}
            {session.courseName}
          </p>
          <p className="text-sm text-muted-foreground">
            <Link href={`/classes/${session.batchId}/sessions/${session.id}`} className="hover:underline">
              {session.batchName}
            </Link>{" "}
            · session {session.sessionNumber} · {session.roomName} · {session.teacherName} · {session.branchCode}
          </p>
        </div>
        <Badge variant={completed ? "success" : session.status === "IN_PROGRESS" ? "warning" : "outline"}>{SESSION_STATUS_LABEL[session.status]}</Badge>
      </CardHeader>
      <CardContent className="grid gap-3 px-4">
        {session.roster.length === 0 ? (
          <p className="text-sm text-muted-foreground">No students enrolled for this date.</p>
        ) : (
          <ul className="divide-y rounded-md border">
            {session.roster.map((r) => (
              <li key={r.studentId} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                <div className="min-w-0 text-sm">
                  <Link href={`/students/${r.studentId}`} className="font-medium hover:underline">
                    {r.name}
                  </Link>
                  <span className="ml-2 font-mono text-xs text-muted-foreground">{r.code}</span>
                  {r.method && r.method !== "MANUAL" ? (
                    <span className="ml-2 text-xs text-muted-foreground">via {r.method === "QR_CODE" ? "QR" : "kiosk PIN"}</span>
                  ) : null}
                </div>
                <div className="flex flex-wrap gap-1" role="radiogroup" aria-label={`Attendance for ${r.name}`}>
                  {ATTENDANCE_STATUSES.map((s) => {
                    const on = marks[r.studentId] === s;
                    return (
                      <button
                        key={s}
                        type="button"
                        role="radio"
                        aria-checked={on}
                        disabled={pending || !started}
                        onClick={() => setMarks((m) => ({ ...m, [r.studentId]: s }))}
                        className={cn(
                          "rounded-md border px-2.5 py-1 text-xs font-medium transition-colors disabled:opacity-50",
                          on ? TONE[s] : "border-border text-muted-foreground hover:bg-muted",
                        )}
                      >
                        {ATTENDANCE_LABEL[s]}
                      </button>
                    );
                  })}
                </div>
              </li>
            ))}
          </ul>
        )}

        {session.roster.length > 0 ? (
          started ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={pending}
                onClick={() => setMarks((m) => Object.fromEntries(session.roster.map((r) => [r.studentId, m[r.studentId] ?? "PRESENT"])))}
              >
                <CheckCheck /> Mark the rest present
              </Button>
              <div className="flex flex-wrap items-center gap-2">
                {unmarked ? <span className="text-xs text-muted-foreground">{unmarked} not marked</span> : null}
                <Button type="button" size="sm" variant={completed ? "default" : "outline"} disabled={pending || !dirty} onClick={() => save(false)}>
                  {pending ? <Loader2 className="animate-spin" /> : null} {completed ? "Save correction" : "Save"}
                </Button>
                {!completed ? (
                  <Button type="button" size="sm" disabled={pending} onClick={() => save(true)}>
                    {pending ? <Loader2 className="animate-spin" /> : null} Save & close session
                  </Button>
                ) : null}
              </div>
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">Attendance opens 30 minutes before the class starts.</p>
          )
        ) : null}
        {completed ? (
          <p className="text-xs text-muted-foreground">
            This session is closed. Corrections update the record; students changed to present also get the session&apos;s lesson marked as done.
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}
