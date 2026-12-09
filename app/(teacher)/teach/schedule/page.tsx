import Link from "next/link";
import { AlertTriangle, ChevronLeft, ChevronRight } from "lucide-react";
import { requirePagePermission } from "@/lib/auth/guards";
import { withRLS } from "@/lib/db/with-rls";
import { listTeacherSessions } from "@/lib/services/operations/attendance.service";
import { findTightChanges, totalHours, weekKeys, weekStartKey } from "@/lib/services/operations/teacher-schedule";
import { addDaysToKey, DEFAULT_TIMEZONE, dateKeyInZone, formatShortDate, formatTime, minutesToHHMM, zonedTimeToUtc } from "@/lib/utils/dates";
import { ScheduleWeek, type ScheduleEvent } from "@/components/teach/schedule-week";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

export const metadata = { title: "My schedule" };

const KEY = /^\d{4}-\d{2}-\d{2}$/;

export default async function MySchedulePage({ searchParams }: { searchParams: Promise<{ week?: string }> }) {
  const user = await requirePagePermission("teach:access");
  if (!user.teacherId) return <p className="text-muted-foreground">Only teachers have a schedule.</p>;
  const teacherId = user.teacherId;

  const { week } = await searchParams;
  const today = dateKeyInZone(new Date(), DEFAULT_TIMEZONE);
  const monday = weekStartKey(week && KEY.test(week) ? week : today);
  // Pad a day each side so branches in other zones (WITA/WIT) are fully covered.
  const from = zonedTimeToUtc(addDaysToKey(monday, -1), 0, DEFAULT_TIMEZONE);
  const to = zonedTimeToUtc(addDaysToKey(monday, 8), 0, DEFAULT_TIMEZONE);

  const { sessions, trials, availability } = await withRLS(user, async (tx) => {
    const [sessions, trials, availability] = await Promise.all([
      listTeacherSessions(tx, { teacherId, from, to }),
      tx.trialSlot.findMany({
        where: { teacherId, cancelledAt: null, startsAt: { gte: from, lt: to } },
        orderBy: { startsAt: "asc" },
        select: {
          id: true,
          startsAt: true,
          endsAt: true,
          capacity: true,
          bookedCount: true,
          room: { select: { name: true } },
          course: { select: { name: true } },
          branch: { select: { code: true, timezone: true } },
        },
      }),
      tx.teacherAvailability.findMany({
        where: { teacherId },
        select: { dayOfWeek: true, startMinute: true, endMinute: true, branch: { select: { code: true } } },
      }),
    ]);
    return { sessions, trials, availability };
  });

  const days = new Set(weekKeys(monday));
  const events: ScheduleEvent[] = [
    ...sessions.map((s) => ({
      id: s.id,
      kind: "class" as const,
      startsAt: s.startsAt.toISOString(),
      endsAt: s.endsAt.toISOString(),
      timeZone: s.branch.timezone,
      branchCode: s.branch.code,
      title: s.batch.course.name,
      subtitle: `${s.batch.name} · ${s.room.name}${s.lesson ? ` · ${s.lesson.title}` : ""}`,
      href: `/teach/sessions/${s.id}`,
      status: s.status,
    })),
    ...trials.map((t) => ({
      id: t.id,
      kind: "trial" as const,
      startsAt: t.startsAt.toISOString(),
      endsAt: t.endsAt.toISOString(),
      timeZone: t.branch.timezone,
      branchCode: t.branch.code,
      title: t.bookedCount > 0 ? "Free trial" : "Trial slot (no bookings)",
      subtitle: `${t.bookedCount}/${t.capacity} booked · ${t.room.name}${t.course ? ` · ${t.course.name}` : ""}`,
      href: t.bookedCount > 0 && dateKeyInZone(t.startsAt, t.branch.timezone) === today ? "/teach" : undefined,
      status: "SCHEDULED",
    })),
  ].filter((e) => days.has(dateKeyInZone(e.startsAt, e.timeZone)));

  const working = events.filter((e) => e.status !== "CANCELLED" && (e.kind === "class" || !e.title.startsWith("Trial slot")));
  const tight = findTightChanges(working);
  const byId = new Map(events.map((e) => [e.id, e]));

  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">My schedule</h1>
          <p className="text-sm text-muted-foreground">
            Week of {formatShortDate(`${monday}T12:00:00Z`, "UTC", "en-GB")} · {working.filter((e) => e.kind === "class").length} classes ·{" "}
            {working.filter((e) => e.kind === "trial").length} trials · {totalHours(working)} h
          </p>
        </div>
        <div className="flex items-center gap-1">
          <Button asChild variant="outline" size="icon" aria-label="Previous week">
            <Link href={`/teach/schedule?week=${addDaysToKey(monday, -7)}`}>
              <ChevronLeft />
            </Link>
          </Button>
          <Button asChild variant="outline" size="sm">
            <Link href="/teach/schedule">This week</Link>
          </Button>
          <Button asChild variant="outline" size="icon" aria-label="Next week">
            <Link href={`/teach/schedule?week=${addDaysToKey(monday, 7)}`}>
              <ChevronRight />
            </Link>
          </Button>
        </div>
      </div>

      {tight.length > 0 ? (
        <Card className="border-warning/50 bg-warning/10 py-3">
          <CardContent className="grid gap-1 px-4 text-sm">
            {tight.map((t) => {
              const a = byId.get(t.fromId)!;
              const b = byId.get(t.toId)!;
              return (
                <p key={`${t.fromId}-${t.toId}`} className="flex items-start gap-2">
                  <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                  <span>
                    {formatShortDate(b.startsAt, b.timeZone, "en-GB")}: {a.branchCode} until {formatTime(a.endsAt, a.timeZone)} →{" "}
                    {b.branchCode} at {formatTime(b.startsAt, b.timeZone)}
                    {t.gapMinutes < 0 ? " — these overlap" : ` — only ${t.gapMinutes} min to travel`}. Tell your branch manager if this needs
                    changing.
                  </span>
                </p>
              );
            })}
          </CardContent>
        </Card>
      ) : null}

      <ScheduleWeek
        days={weekKeys(monday)}
        today={today}
        events={events}
        availability={availability.map((a) => ({
          dayOfWeek: a.dayOfWeek,
          startTime: minutesToHHMM(a.startMinute),
          endTime: minutesToHHMM(a.endMinute),
          branchCode: a.branch.code,
        }))}
      />

      <p className="text-xs text-muted-foreground">
        Times are shown in each branch&apos;s local time. Shaded bands are your weekly availability.{" "}
        <Link href="/teach/availability" className="text-primary hover:underline">
          Edit availability
        </Link>
      </p>
    </div>
  );
}
