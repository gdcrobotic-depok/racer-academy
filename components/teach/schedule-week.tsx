import Link from "next/link";
import { DAY_SHORT, hhmmToMinutes } from "@/lib/constants/operations";
import { mondayIndex, type WindowLike } from "@/lib/services/operations/teacher-schedule";
import { dateKeyInZone, formatTime, minuteOfDayInZone } from "@/lib/utils/dates";
import { cn } from "@/lib/utils/cn";
import { Badge } from "@/components/ui/badge";

export interface ScheduleEvent {
  id: string;
  kind: "class" | "trial";
  startsAt: string;
  endsAt: string;
  timeZone: string;
  branchCode: string;
  title: string;
  subtitle: string;
  href?: string;
  status: string;
}

const DAY_START = 7 * 60;
const DAY_END = 21 * 60;
const PX_PER_MIN = 0.8; // 14 h → 672 px
const HOURS = Array.from({ length: (DAY_END - DAY_START) / 60 + 1 }, (_, i) => DAY_START / 60 + i);

const dayLabel = (key: string) =>
  new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${key}T12:00:00Z`));

function EventBody({ e }: { e: ScheduleEvent }) {
  return (
    <>
      <p className="truncate font-medium">
        <span className="tabular-nums">
          {formatTime(e.startsAt, e.timeZone)}–{formatTime(e.endsAt, e.timeZone)}
        </span>{" "}
        {e.title}
      </p>
      <p className="truncate text-muted-foreground">
        <span className="font-mono">{e.branchCode}</span> · {e.subtitle}
      </p>
    </>
  );
}

const tone = (e: ScheduleEvent) =>
  e.status === "CANCELLED"
    ? "border-dashed bg-muted/40 text-muted-foreground line-through"
    : e.kind === "trial"
      ? "border-info/40 bg-info/10"
      : e.status === "COMPLETED"
        ? "border-success/40 bg-success/10"
        : e.status === "IN_PROGRESS"
          ? "border-warning/60 bg-warning/15"
          : "border-primary/30 bg-accent";

/**
 * A teacher's week across branches. Desktop: a time grid with availability bands
 * behind the events. Phone: a day-by-day agenda. Each event is positioned in its own
 * branch's local time. Server component — no client JS.
 */
export function ScheduleWeek({
  days,
  today,
  events,
  availability,
}: {
  days: string[];
  today: string;
  events: ScheduleEvent[];
  availability: (WindowLike & { branchCode: string })[];
}) {
  const eventsOn = (key: string) =>
    events.filter((e) => dateKeyInZone(e.startsAt, e.timeZone) === key).sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));

  return (
    <>
      {/* Phone: agenda */}
      <ol className="grid gap-4 md:hidden">
        {days.map((key) => {
          const list = eventsOn(key);
          return (
            <li key={key}>
              <h2 className={cn("mb-1.5 text-sm font-semibold", key === today && "text-primary")}>
                {dayLabel(key)}
                {key === today ? " · today" : ""}
              </h2>
              {list.length === 0 ? (
                <p className="text-sm text-muted-foreground">Free</p>
              ) : (
                <ul className="grid gap-1.5">
                  {list.map((e) => {
                    const card = <div className={cn("rounded-md border p-2.5 text-sm", tone(e))}><EventBody e={e} /></div>;
                    return <li key={e.id}>{e.href ? <Link href={e.href}>{card}</Link> : card}</li>;
                  })}
                </ul>
              )}
            </li>
          );
        })}
      </ol>

      {/* Desktop: week grid */}
      <div className="hidden overflow-x-auto rounded-lg border bg-card md:block">
        <div className="grid min-w-[56rem] grid-cols-[3rem_repeat(7,1fr)]">
          <div />
          {days.map((key, i) => (
            <div key={key} className={cn("border-l px-2 py-2 text-center text-xs font-medium", key === today && "bg-accent text-accent-foreground")}>
              {DAY_SHORT[(i + 1) % 7]} {dayLabel(key).replace(/^\w+ /, "")}
            </div>
          ))}

          <div className="relative" style={{ height: (DAY_END - DAY_START) * PX_PER_MIN }}>
            {HOURS.map((h) => (
              <span key={h} className="absolute right-1 -translate-y-1/2 text-[10px] text-muted-foreground tabular-nums" style={{ top: (h * 60 - DAY_START) * PX_PER_MIN }}>
                {String(h).padStart(2, "0")}:00
              </span>
            ))}
          </div>

          {days.map((key, col) => {
            const bands = availability.filter((a) => mondayIndex(a.dayOfWeek) === col);
            return (
              <div key={key} className="relative border-l" style={{ height: (DAY_END - DAY_START) * PX_PER_MIN }}>
                {HOURS.map((h) => (
                  <div key={h} className="absolute inset-x-0 border-t border-border/60" style={{ top: (h * 60 - DAY_START) * PX_PER_MIN }} />
                ))}
                {bands.map((b, k) => {
                  const s = Math.max(hhmmToMinutes(b.startTime), DAY_START);
                  const e = Math.min(hhmmToMinutes(b.endTime), DAY_END);
                  if (e <= s) return null;
                  return (
                    <div
                      key={k}
                      title={`Available at ${b.branchCode} ${b.startTime}–${b.endTime}`}
                      className="absolute inset-x-0 bg-muted/70"
                      style={{ top: (s - DAY_START) * PX_PER_MIN, height: (e - s) * PX_PER_MIN }}
                    >
                      <span className="absolute top-0.5 right-1 font-mono text-[9px] text-muted-foreground">{b.branchCode}</span>
                    </div>
                  );
                })}
                {eventsOn(key).map((e) => {
                  const start = Math.max(minuteOfDayInZone(e.startsAt, e.timeZone), DAY_START);
                  const end = Math.min(start + (Date.parse(e.endsAt) - Date.parse(e.startsAt)) / 60_000, DAY_END);
                  if (end <= start) return null;
                  const block = (
                    <div
                      className={cn("absolute inset-x-1 overflow-hidden rounded-md border px-1.5 py-1 text-[11px] leading-tight shadow-xs", tone(e))}
                      style={{ top: (start - DAY_START) * PX_PER_MIN + 1, height: Math.max((end - start) * PX_PER_MIN - 2, 18) }}
                    >
                      <EventBody e={e} />
                    </div>
                  );
                  return e.href ? (
                    <Link key={e.id} href={e.href} aria-label={`${e.title} ${formatTime(e.startsAt, e.timeZone)} at ${e.branchCode}`}>
                      {block}
                    </Link>
                  ) : (
                    <div key={e.id}>{block}</div>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>

      <div className="flex flex-wrap gap-2 text-xs text-muted-foreground" aria-label="Legend">
        <Badge variant="outline" className="border-primary/30 bg-accent">Class</Badge>
        <Badge variant="outline" className="border-info/40 bg-info/10">Free trial</Badge>
        <Badge variant="outline" className="border-success/40 bg-success/10">Completed</Badge>
        <Badge variant="outline" className="bg-muted/70">Available</Badge>
      </div>
    </>
  );
}
