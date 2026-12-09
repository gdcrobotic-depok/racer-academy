"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CheckCheck, Loader2, Package, Play, QrCode } from "lucide-react";
import { toast } from "sonner";
import {
  completeSessionAction,
  markAttendanceAction,
  setSessionLessonAction,
  startSessionAction,
} from "@/lib/actions/attendance.actions";
import { SESSION_STATUS_LABEL, type AttendanceStatusValue } from "@/lib/constants/operations";
import type { SessionView } from "@/lib/services/operations/attendance.service";
import { formatDate, formatTime, timezoneLabel } from "@/lib/utils/dates";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { NativeSelect } from "@/components/ui/native-select";
import { AttendanceButtons } from "./attendance-buttons";
import { SessionQr } from "./session-qr";

/** How often an open session re-fetches, so QR check-ins from phones appear live. */
const LIVE_REFRESH_MS = 15_000;

export function SessionPanel({ session, studentHref }: { session: SessionView; studentHref: (studentId: string) => string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [roster, setRoster] = useState(session.roster);
  const tz = session.timeZone;
  const open = session.status === "SCHEDULED" || session.status === "IN_PROGRESS";
  const live = session.status === "IN_PROGRESS";

  useEffect(() => setRoster(session.roster), [session.roster]);

  useEffect(() => {
    if (!live) return;
    const id = setInterval(() => router.refresh(), LIVE_REFRESH_MS);
    return () => clearInterval(id);
  }, [live, router]);

  const mark = (studentId: string, status: AttendanceStatusValue) => {
    const previous = roster;
    setRoster((rows) => rows.map((r) => (r.studentId === studentId ? { ...r, status, method: "MANUAL" } : r)));
    startTransition(async () => {
      const result = await markAttendanceAction({ sessionId: session.id, studentId, status });
      if (!result.ok) {
        setRoster(previous);
        toast.error(result.error.message);
      }
    });
  };

  const start = () =>
    startTransition(async () => {
      const result = await startSessionAction(session.id);
      if (!result.ok) toast.error(result.error.message);
    });

  const complete = () =>
    startTransition(async () => {
      const unmarked = roster.filter((r) => !r.status).length;
      if (unmarked > 0 && !window.confirm(`${unmarked} student(s) are unmarked and will be recorded absent. Complete the session?`)) return;
      const result = await completeSessionAction(session.id);
      if (!result.ok) {
        toast.error(result.error.message);
        return;
      }
      const { attended, absent, badgesAwarded } = result.data;
      toast.success(
        `Session completed: ${attended} attended, ${absent} absent${badgesAwarded ? `, ${badgesAwarded} badge(s) awarded` : ""}.`,
      );
    });

  const setLesson = (lessonId: string) =>
    startTransition(async () => {
      const result = await setSessionLessonAction({ sessionId: session.id, lessonId });
      if (!result.ok) toast.error(result.error.message);
    });

  const marked = roster.filter((r) => r.status === "PRESENT" || r.status === "LATE").length;

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
      <div className="grid content-start gap-6">
        <div className="flex flex-col gap-1">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-bold tracking-tight">
              {session.courseName} · #{session.sessionNumber}
            </h1>
            <Badge variant={live ? "warning" : session.status === "COMPLETED" ? "success" : "secondary"}>
              {SESSION_STATUS_LABEL[session.status]}
            </Badge>
          </div>
          <p className="text-sm text-muted-foreground">
            {formatDate(session.startsAt, tz, "en-GB")} · {formatTime(session.startsAt, tz)}–{formatTime(session.endsAt, tz)}{" "}
            {timezoneLabel(tz)} · {session.roomName} · {session.batchName} · {session.teacherName}
          </p>
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center justify-between gap-2">
              <span>Attendance</span>
              <span className="text-sm font-normal text-muted-foreground tabular-nums">
                {marked}/{roster.length} present
              </span>
            </CardTitle>
          </CardHeader>
          <CardContent>
            {roster.length === 0 ? <p className="text-sm text-muted-foreground">No students enrolled for this date.</p> : null}
            <ul className="divide-y">
              {roster.map((r) => (
                <li key={r.studentId} className="grid gap-2 py-3 sm:grid-cols-[1fr_20rem] sm:items-center">
                  <div className="min-w-0">
                    <Link href={studentHref(r.studentId)} className="font-medium hover:underline">
                      {r.name}
                    </Link>
                    <p className="flex flex-wrap items-center gap-x-3 text-xs text-muted-foreground">
                      <span>{r.code}</span>
                      {r.kit ? (
                        <span className="inline-flex items-center gap-1">
                          <Package className="size-3" /> {r.kit}
                        </span>
                      ) : null}
                      {r.method === "QR_CODE" ? (
                        <span className="inline-flex items-center gap-1 text-success">
                          <QrCode className="size-3" /> QR {r.checkInAt ? formatTime(r.checkInAt, tz) : ""}
                        </span>
                      ) : null}
                      {r.method === "TEACHER_PIN" ? <span>via kiosk</span> : null}
                    </p>
                  </div>
                  <AttendanceButtons
                    label={`Attendance for ${r.name}`}
                    value={r.status}
                    disabled={!open || pending}
                    onChange={(s) => mark(r.studentId, s)}
                  />
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      </div>

      <div className="grid content-start gap-4">
        {session.status === "SCHEDULED" ? (
          <Button size="lg" onClick={start} disabled={pending}>
            {pending ? <Loader2 className="animate-spin" /> : <Play />} Start session &amp; show QR
          </Button>
        ) : null}

        {live ? <SessionQr sessionId={session.id} title={`${session.courseName} — check in`} /> : null}

        {open ? (
          <Button size="lg" variant={live ? "default" : "outline"} onClick={complete} disabled={pending}>
            {pending ? <Loader2 className="animate-spin" /> : <CheckCheck />} Complete session
          </Button>
        ) : null}

        <Card className="gap-3 py-4">
          <CardHeader className="px-4">
            <CardTitle className="text-sm">Lesson taught</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-2 px-4">
            <NativeSelect
              value={session.lessonId ?? ""}
              disabled={!open || pending}
              onChange={(e) => setLesson(e.target.value)}
              aria-label="Lesson taught"
            >
              <option value="">No lesson linked</option>
              {session.lessons.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.title}
                </option>
              ))}
            </NativeSelect>
            <p className="text-xs text-muted-foreground">
              Completing the session marks this lesson done for everyone present and checks badge rules.
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
