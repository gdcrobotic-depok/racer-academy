import Link from "next/link";
import { requirePagePermission } from "@/lib/auth/guards";
import { branchScope } from "@/lib/auth/permissions";
import { withRLS } from "@/lib/db/with-rls";
import { MONTH_LABELS, PERIOD_STATUS_LABEL } from "@/lib/constants/finance";
import { listPeriods } from "@/lib/services/accounting/period.service";
import { dateKeyInZone, DEFAULT_TIMEZONE } from "@/lib/utils/dates";
import { EnsureYearButton, PeriodActions } from "@/components/finance/period-actions";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export const metadata = { title: "Fiscal periods" };

export default async function PeriodsPage({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  const user = await requirePagePermission("finance:read");
  const thisYear = Number(dateKeyInZone(new Date(), DEFAULT_TIMEZONE).slice(0, 4));
  const { year: raw } = await searchParams;
  const year = Number(raw) >= 2000 && Number(raw) <= 2100 ? Number(raw) : thisYear;
  const periods = await withRLS(user, (tx) => listPeriods(tx, year));
  const canManage = branchScope(user.roles, "finance:write").all;
  const isSuperAdmin = user.roles.some((r) => r.role === "SUPER_ADMIN");

  return (
    <>
      <PageHeader
        title="Fiscal periods"
        description="Close a month once it is reconciled (only finance adjustments allowed), lock it after reporting (no postings at all). Postings for closed months move to the current month."
        actions={
          <>
            <Button asChild variant="ghost" size="sm">
              <Link href={`/finance/periods?year=${year - 1}`}>← {year - 1}</Link>
            </Button>
            <Button asChild variant="ghost" size="sm">
              <Link href={`/finance/periods?year=${year + 1}`}>{year + 1} →</Link>
            </Button>
          </>
        }
      />
      {periods.length < 12 && canManage ? <EnsureYearButton year={year} /> : null}
      <Card className="mt-4 max-w-3xl py-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Month</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Entries</TableHead>
              <TableHead>Closed by</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {periods.length === 0 ? (
              <TableRow>
                <TableCell colSpan={5} className="h-20 text-center text-muted-foreground">
                  No periods for {year} yet.
                </TableCell>
              </TableRow>
            ) : (
              periods.map((p) => (
                <TableRow key={p.id}>
                  <TableCell className="font-medium">
                    {MONTH_LABELS[p.month - 1]} {p.year}
                  </TableCell>
                  <TableCell>
                    <Badge variant={p.status === "OPEN" ? "success" : p.status === "CLOSED" ? "warning" : "secondary"}>
                      {PERIOD_STATUS_LABEL[p.status]}
                    </Badge>
                  </TableCell>
                  <TableCell className="tabular-nums">{p._count.journalEntries}</TableCell>
                  <TableCell className="text-sm text-muted-foreground">{p.closedBy?.fullName ?? "—"}</TableCell>
                  <TableCell>{canManage ? <PeriodActions periodId={p.id} status={p.status} isSuperAdmin={isSuperAdmin} /> : null}</TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </Card>
    </>
  );
}
