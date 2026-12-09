import Link from "next/link";
import { CalendarDays, KeyRound, Sparkles } from "lucide-react";
import { requirePagePermission } from "@/lib/auth/guards";
import { withRLS } from "@/lib/db/with-rls";
import { DEFAULT_TIMEZONE, addDaysToKey, dateKeyInZone, formatDate, formatTime, zonedTimeToUtc } from "@/lib/utils/dates";
import { SESSION_STATUS_LABEL } from "@/lib/constants/operations";
import { listTeacherSessions } from "@/lib/services/operations/attendance.service";
import { hasTeacherPin } from "@/lib/services/operations/teacher-pin.service";
import { TrialBookingActions } from "@/components/crm/trial-booking-actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export const metadata = { title: "Today" };

export default async function TeachHomePage() {
  const user = await requirePagePermission("teach:access");
  if (!user.teacherId) {
    return <p className="text-muted-foreground">Your account has no teacher profile. Ask an administrator to create one.</p>;
  }
  const teacherId = user.teacherId;

  const tz = DEFAULT_TIMEZONE;
  const today = dateKeyInZone(new Date(), tz);
  const from = zonedTimeToUtc(today, 0, tz);
  const to = zonedTimeToUtc(addDaysToKey(today, 7), 0, tz);

  const [sessions, trials, pinSet, courses] = await Promise.all([
    withRLS(user, (tx) => listTeacherSessions(tx, { teacherId, from, to })),
    withRLS(user, (tx) =>
      tx.trialSlot.findMany({
        where: { teacherId, cancelledAt: null, bookedCount: { gt: 0 }, startsAt: { gte: from, lt: zonedTimeToUtc(addDaysToKey(today, 1), 0, tz) } },
        orderBy: { startsAt: "asc" },
        select: {
          id: true,
          startsAt: true,
          room: { select: { name: true } },
          bookings: {
            where: { status: { in: ["BOOKED", "CONFIRMED"] } },
            select: { id: true, lead: { select: { id: true, childName: true, childAge: true } } },
          },
        },
      }),
    ),
    hasTeacherPin(teacherId),
    withRLS(user, (tx) =>
      tx.course.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    ),
  ]);

  const byDay = new Map<string, typeof sessions>();
  for (const s of sessions) {
    const key = dateKeyInZone(s.startsAt, s.branch.timezone);
    byDay.set(key, [...(byDay.get(key) ?? []), s]);
  }

  return (
    <div className="grid gap-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Hi, {user.fullName.split(" ")[0]}</h1>
        <p className="text-sm text-muted-foreground">{formatDate(new Date(), tz, "en-GB")}</p>
      </div>

      {!pinSet ? (
        <Card className="border-warning/50 bg-warning/10 py-4">
          <CardContent className="flex flex-wrap items-center justify-between gap-3 px-4 text-sm">
            <span className="flex items-center gap-2">
              <KeyRound className="size-4" /> Set a kiosk PIN to take attendance on the lab tablet.
            </span>
            <Button asChild size="sm">
              <Link href="/teach/pin">Set PIN</Link>
            </Button>
          </CardContent>
        </Card>
      ) : null}

      {trials.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Sparkles className="size-5 text-primary" /> Free trials today
            </CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3 text-sm">
            {trials.map((t) => (
              <div key={t.id} className="grid gap-2">
                <p className="font-medium">
                  {formatTime(t.startsAt, tz)} · {t.room.name}
                </p>
                <ul className="grid gap-2">
                  {t.bookings.map((b) => (
                    <li key={b.id} className="rounded-lg border p-3">
                      <p>
                        {b.lead.childName} <span className="text-muted-foreground">({b.lead.childAge} years)</span>
                      </p>
                      <TrialBookingActions bookingId={b.id} canManage={false} canRecordOutcome slots={[]} courses={courses} />
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <CalendarDays className="size-5" /> Next 7 days
          </CardTitle>
        </CardHeader>
        <CardContent className="grid gap-5">
          {sessions.length === 0 ? <p className="text-sm text-muted-foreground">No classes scheduled.</p> : null}
          {[...byDay.entries()].map(([key, list]) => (
            <section key={key} className="grid gap-2">
              <h2 className="text-sm font-semibold">{key === today ? "Today" : formatDate(list[0]!.startsAt, tz, "en-GB")}</h2>
              <ul className="grid gap-2">
                {list.map((s) => (
                  <li key={s.id}>
                    <Link
                      href={`/teach/sessions/${s.id}`}
                      className="flex items-center justify-between gap-3 rounded-lg border bg-card p-3 text-sm transition-colors hover:bg-accent/50"
                    >
                      <div>
                        <p className="font-medium">
                          {formatTime(s.startsAt, s.branch.timezone)}–{formatTime(s.endsAt, s.branch.timezone)} · {s.batch.course.name}
                        </p>
                        <p className="text-muted-foreground">
                          {s.batch.name} · {s.room.name}
                          {s.lesson ? ` · ${s.lesson.title}` : ""}
                        </p>
                      </div>
                      <Badge variant={s.status === "IN_PROGRESS" ? "warning" : s.status === "COMPLETED" ? "success" : "secondary"}>
                        {SESSION_STATUS_LABEL[s.status]}
                      </Badge>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
