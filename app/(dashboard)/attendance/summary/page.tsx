import Link from "next/link";
import { requirePagePermission } from "@/lib/auth/guards";
import { branchScope } from "@/lib/auth/permissions";
import { withRLS } from "@/lib/db/with-rls";
import { attendanceSummary } from "@/lib/services/operations/attendance-register.service";
import { branchesFor } from "@/lib/services/people/people-page";
import { addDaysToKey, dateKeyInZone, DEFAULT_TIMEZONE } from "@/lib/utils/dates";
import { attendanceSummaryQuerySchema } from "@/lib/validations/people";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export const metadata = { title: "Attendance summary" };

export default async function AttendanceSummaryPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requirePagePermission("classes:manage");
  const query = attendanceSummaryQuerySchema.parse(await searchParams);
  const today = dateKeyInZone(new Date(), DEFAULT_TIMEZONE);
  const to = query.to ?? today;
  const from = query.from && query.from <= to ? query.from : addDaysToKey(to, -29);

  const scope = branchScope(user.roles, "classes:manage");
  const branchIds = query.branch && (scope.all || scope.branchIds.includes(query.branch)) ? [query.branch] : scope.all ? undefined : scope.branchIds;

  const [branches, batches, rows] = await withRLS(user, async (tx) => [
    await branchesFor(tx, user, "classes:manage"),
    await tx.classBatch.findMany({
      where: { ...(branchIds ? { branchId: { in: branchIds } } : {}), status: { in: ["OPEN", "ONGOING", "COMPLETED"] } },
      orderBy: { code: "asc" },
      select: { id: true, code: true, name: true },
    }),
    await attendanceSummary(tx, { branchIds, from, to, batchId: query.batch }),
  ] as const);

  const totals = rows.reduce(
    (t, r) => ({ present: t.present + r.PRESENT + r.LATE, counted: t.counted + r.PRESENT + r.LATE + r.ABSENT }),
    { present: 0, counted: 0 },
  );

  return (
    <>
      <PageHeader
        title="Attendance summary"
        description={`${from} to ${to} · closed sessions only · overall ${totals.counted ? Math.round((totals.present / totals.counted) * 100) : 0}% attendance. Excused absences don't lower the rate.`}
      />
      <form className="mb-6 flex flex-wrap items-end gap-3 rounded-lg border bg-card p-3">
        <div className="grid gap-1.5">
          <Label htmlFor="from">From</Label>
          <Input id="from" name="from" type="date" defaultValue={from} className="w-40" />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="to">To</Label>
          <Input id="to" name="to" type="date" defaultValue={to} className="w-40" />
        </div>
        {branches.length > 1 ? (
          <div className="grid gap-1.5">
            <Label htmlFor="branch">Branch</Label>
            <div className="w-44">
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
        <div className="grid gap-1.5">
          <Label htmlFor="batch">Class</Label>
          <div className="w-56">
            <NativeSelect id="batch" name="batch" defaultValue={query.batch ?? ""}>
              <option value="">All classes</option>
              {batches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.code} · {b.name}
                </option>
              ))}
            </NativeSelect>
          </div>
        </div>
        <Button type="submit" variant="secondary">
          Apply
        </Button>
      </form>

      <Card className="py-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Student</TableHead>
              <TableHead>Class</TableHead>
              <TableHead className="text-right">Present</TableHead>
              <TableHead className="text-right">Late</TableHead>
              <TableHead className="text-right">Absent</TableHead>
              <TableHead className="text-right">Excused</TableHead>
              <TableHead className="text-right">Attendance</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={7} className="h-24 text-center text-muted-foreground">
                  No closed sessions in this range.
                </TableCell>
              </TableRow>
            ) : (
              rows.map((r) => {
                const pct = r.rate === null ? null : Math.round(r.rate * 100);
                return (
                  <TableRow key={`${r.studentId}-${r.batchCode}`}>
                    <TableCell>
                      <Link href={`/students/${r.studentId}`} className="font-medium hover:underline">
                        {r.name}
                      </Link>
                      <span className="block font-mono text-xs text-muted-foreground">{r.code}</span>
                    </TableCell>
                    <TableCell className="whitespace-normal">
                      {r.courseName}
                      <span className="block text-xs text-muted-foreground">{r.batchCode}</span>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{r.PRESENT}</TableCell>
                    <TableCell className="text-right tabular-nums">{r.LATE}</TableCell>
                    <TableCell className="text-right tabular-nums">{r.ABSENT}</TableCell>
                    <TableCell className="text-right tabular-nums">{r.EXCUSED}</TableCell>
                    <TableCell className="text-right">
                      {pct === null ? (
                        "—"
                      ) : (
                        <Badge variant={pct >= 80 ? "success" : pct >= 60 ? "warning" : "destructive"} className="tabular-nums">
                          {pct}%
                        </Badge>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </Card>
    </>
  );
}
