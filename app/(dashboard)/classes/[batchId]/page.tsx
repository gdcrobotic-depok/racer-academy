import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { z } from "zod";
import { requirePagePermission } from "@/lib/auth/guards";
import { hasPermission } from "@/lib/auth/permissions";
import { withRLS } from "@/lib/db/with-rls";
import { BATCH_STATUS_LABEL, DAY_LABELS, SESSION_STATUS_LABEL } from "@/lib/constants/operations";
import { getBatchDetail, listEnrollableStudents } from "@/lib/services/operations/batch.service";
import { listAssignableKits } from "@/lib/services/operations/kit.service";
import { dateKeyInZone, formatShortDate, formatTime, minutesToHHMM } from "@/lib/utils/dates";
import { CancelSessionButton } from "@/components/classes/cancel-session-button";
import { GenerateSessionsControl } from "@/components/classes/generate-sessions-control";
import { RosterManager } from "@/components/classes/roster-manager";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export const metadata = { title: "Batch" };

export default async function BatchPage({ params }: { params: Promise<{ batchId: string }> }) {
  const user = await requirePagePermission("classes:manage");
  const { batchId } = await params;
  if (!z.uuid().safeParse(batchId).success) notFound();

  const data = await withRLS(user, async (tx) => {
    const batch = await getBatchDetail(tx, batchId);
    if (!batch) return null;
    const [students, kits] = await Promise.all([
      listEnrollableStudents(tx, batch.branchId, batch.id),
      listAssignableKits(tx, batch.branchId, batch.course.requiredKitType?.id ?? null),
    ]);
    return { batch, students, kits };
  });
  if (!data) notFound();
  const { batch, students, kits } = data;
  if (!hasPermission(user.roles, "classes:manage", batch.branchId)) notFound();

  const tz = batch.branch.timezone;
  const now = Date.now();
  const upcoming = batch.sessions.filter((s) => s.endsAt.getTime() >= now || s.status === "IN_PROGRESS");
  const past = batch.sessions.filter((s) => !upcoming.includes(s)).reverse();
  const activeCount = batch.enrollments.filter((e) => e.status === "ACTIVE").length;
  const kitByStudent = new Map(batch.kitAssignments.map((k) => [k.studentId, { assignmentId: k.id, serial: k.kit.serialNumber }]));

  const sessionRow = (s: (typeof batch.sessions)[number]) => (
    <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
      <Link href={`/classes/${batch.id}/sessions/${s.id}`} className="grid gap-0.5 hover:underline">
        <span className="font-medium">
          #{s.sessionNumber} · {formatShortDate(s.startsAt, tz, "en-GB")} {formatTime(s.startsAt, tz)}–{formatTime(s.endsAt, tz)}
        </span>
        <span className="text-muted-foreground">
          {s.lesson?.title ?? "No lesson linked"} · {s.room.name} · {s.teacher.user.fullName}
        </span>
      </Link>
      <div className="flex items-center gap-2">
        {s.status === "COMPLETED" ? (
          <span className="text-xs text-muted-foreground tabular-nums">{s._count.attendance} attended</span>
        ) : null}
        <Badge
          variant={
            s.status === "COMPLETED" ? "success" : s.status === "IN_PROGRESS" ? "warning" : s.status === "CANCELLED" ? "outline" : "secondary"
          }
        >
          {SESSION_STATUS_LABEL[s.status]}
        </Badge>
        {s.status === "SCHEDULED" ? <CancelSessionButton sessionId={s.id} /> : null}
      </div>
    </li>
  );

  return (
    <>
      <Link href="/classes" className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Classes
      </Link>
      <div className="mb-6 flex flex-col gap-1">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-bold tracking-tight">{batch.course.name}</h1>
          <Badge variant={batch.status === "ONGOING" ? "success" : "info"}>{BATCH_STATUS_LABEL[batch.status]}</Badge>
        </div>
        <p className="text-sm text-muted-foreground">
          {batch.name} · {batch.code} · {batch.branch.name} · {batch.primaryTeacher.user.fullName} ·{" "}
          {batch.defaultRoom?.name ?? "no room"} · {activeCount}/{batch.capacity} students
        </p>
        <ul className="mt-1 flex flex-wrap gap-2 text-sm">
          {batch.schedules.map((r) => (
            <li key={r.id} className="rounded-md bg-muted px-2 py-0.5">
              {DAY_LABELS[r.dayOfWeek]} {minutesToHHMM(r.startMinute)}–{minutesToHHMM(r.endMinute)}
              {r.room ? ` · ${r.room.name}` : ""}
            </li>
          ))}
        </ul>
      </div>

      <div className="grid gap-6 xl:grid-cols-[1.2fr_1fr]">
        <Card>
          <CardHeader>
            <CardTitle>Roster</CardTitle>
          </CardHeader>
          <CardContent>
            <RosterManager
              batchId={batch.id}
              capacityLeft={batch.capacity - activeCount}
              defaultStartDate={dateKeyInZone(upcoming[0]?.startsAt ?? new Date(), tz)}
              kitTypeName={batch.course.requiredKitType?.name ?? null}
              enrollments={batch.enrollments.map((e) => ({
                enrollmentId: e.id,
                studentId: e.student.id,
                name: e.student.fullName,
                code: e.student.studentCode,
                status: e.status,
                kit: kitByStudent.get(e.student.id) ?? null,
              }))}
              enrollable={students}
              kits={kits}
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Sessions</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4">
            <GenerateSessionsControl batchId={batch.id} />
            {batch.course.totalSessions ? (
              <p className="text-xs text-muted-foreground">
                {batch.sessions.filter((s) => s.status !== "CANCELLED").length} of {batch.course.totalSessions} course sessions scheduled
              </p>
            ) : null}
            {upcoming.length === 0 ? <p className="text-sm text-muted-foreground">No upcoming sessions.</p> : null}
            <ul className="divide-y">{upcoming.slice(0, 12).map(sessionRow)}</ul>
            {past.length > 0 ? (
              <details>
                <summary className="cursor-pointer text-sm font-medium">Past sessions ({past.length})</summary>
                <ul className="divide-y">{past.map(sessionRow)}</ul>
              </details>
            ) : null}
          </CardContent>
        </Card>
      </div>
    </>
  );
}
