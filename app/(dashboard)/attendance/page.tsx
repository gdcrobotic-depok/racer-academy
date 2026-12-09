import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { requirePagePermission } from "@/lib/auth/guards";
import { branchScope } from "@/lib/auth/permissions";
import { withRLS } from "@/lib/db/with-rls";
import { attendanceDay } from "@/lib/services/operations/attendance-register.service";
import { branchesFor } from "@/lib/services/people/people-page";
import { addDaysToKey, dateKeyInZone, DEFAULT_TIMEZONE, formatDate } from "@/lib/utils/dates";
import { attendanceDayQuerySchema } from "@/lib/validations/people";
import { AttendanceRegister } from "@/components/attendance/attendance-register";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";

export const metadata = { title: "Attendance" };

export default async function AttendancePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requirePagePermission("classes:manage");
  const query = attendanceDayQuerySchema.parse(await searchParams);
  const today = dateKeyInZone(new Date(), DEFAULT_TIMEZONE);
  const date = query.date ?? today;

  const scope = branchScope(user.roles, "classes:manage");
  const branchIds = query.branch && (scope.all || scope.branchIds.includes(query.branch)) ? [query.branch] : scope.all ? undefined : scope.branchIds;

  const [branches, sessions] = await withRLS(user, async (tx) => [await branchesFor(tx, user, "classes:manage"), await attendanceDay(tx, { branchIds, date })] as const);
  const href = (d: string) => `/attendance?date=${d}${query.branch ? `&branch=${query.branch}` : ""}`;
  const marked = sessions.reduce((s, v) => s + v.roster.filter((r) => r.status).length, 0);
  const students = sessions.reduce((s, v) => s + v.roster.length, 0);

  return (
    <>
      <PageHeader
        title="Attendance"
        description={`${formatDate(`${date}T05:00:00Z`, DEFAULT_TIMEZONE)} · ${sessions.length} class(es) · ${marked} of ${students} student(s) marked. Use this for paper registers, late entries and corrections; teachers can still take attendance live in class.`}
      />
      <form className="mb-6 flex flex-wrap items-end gap-3 rounded-lg border bg-card p-3">
        <div className="flex items-end gap-1">
          <Button asChild variant="outline" size="icon" aria-label="Previous day">
            <Link href={href(addDaysToKey(date, -1))}>
              <ChevronLeft />
            </Link>
          </Button>
          <div className="grid gap-1.5">
            <Label htmlFor="date">Date</Label>
            <Input id="date" name="date" type="date" defaultValue={date} className="w-40" />
          </div>
          <Button asChild variant="outline" size="icon" aria-label="Next day">
            <Link href={href(addDaysToKey(date, 1))}>
              <ChevronRight />
            </Link>
          </Button>
        </div>
        {branches.length > 1 ? (
          <div className="grid gap-1.5">
            <Label htmlFor="branch">Branch</Label>
            <div className="w-48">
              <NativeSelect id="branch" name="branch" defaultValue={query.branch ?? ""}>
                <option value="">All my branches</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </NativeSelect>
            </div>
          </div>
        ) : null}
        <Button type="submit" variant="secondary">
          Show
        </Button>
        {date !== today ? (
          <Button asChild variant="ghost">
            <Link href={href(today)}>Today</Link>
          </Button>
        ) : null}
      </form>

      {sessions.length === 0 ? (
        <p className="text-sm text-muted-foreground">No classes on this day.</p>
      ) : (
        <div className="grid max-w-4xl gap-4">
          {sessions.map((s) => (
            <AttendanceRegister key={s.id} session={s} />
          ))}
        </div>
      )}
    </>
  );
}
