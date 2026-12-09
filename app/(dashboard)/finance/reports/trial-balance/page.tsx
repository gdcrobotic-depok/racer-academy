import Link from "next/link";
import { requirePagePermission } from "@/lib/auth/guards";
import { withRLS } from "@/lib/db/with-rls";
import { financeBranches, reportContext } from "@/lib/services/accounting/finance-page";
import { trialBalanceReport } from "@/lib/services/accounting/reports.service";
import { formatIDR } from "@/lib/utils/money";
import { ReportFilters } from "@/components/finance/report-filters";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export const metadata = { title: "Trial balance" };

export default async function TrialBalancePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requirePagePermission("finance:read");
  const ctx = reportContext(user, await searchParams);
  const [tb, branches] = await withRLS(user, (tx) =>
    Promise.all([trialBalanceReport(tx, { branchIds: ctx.branchIds, asOf: ctx.to }), financeBranches(tx, user)]),
  );
  const balanced = tb.totalDebit === tb.totalCredit;

  return (
    <>
      <PageHeader
        title="Trial balance"
        description={`As of ${ctx.to}`}
        actions={<Badge variant={balanced ? "success" : "destructive"}>{balanced ? "Balanced" : "Out of balance"}</Badge>}
      />
      <ReportFilters branches={branches} branch={ctx.branch} asOf={ctx.to} />
      <Card className="max-w-4xl py-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Account</TableHead>
              <TableHead className="text-right">Debit</TableHead>
              <TableHead className="text-right">Credit</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {tb.rows.map((r) => (
              <TableRow key={r.id}>
                <TableCell>
                  <Link href={`/finance/ledger?account=${r.id}&from=2000-01-01&to=${ctx.to}`} className="hover:underline">
                    <span className="mr-2 font-mono text-xs text-muted-foreground">{r.code}</span>
                    {r.name}
                  </Link>
                </TableCell>
                <TableCell className="text-right tabular-nums">{r.debit ? formatIDR(r.debit) : ""}</TableCell>
                <TableCell className="text-right tabular-nums">{r.credit ? formatIDR(r.credit) : ""}</TableCell>
              </TableRow>
            ))}
            <TableRow className="font-semibold">
              <TableCell>Total</TableCell>
              <TableCell className="text-right tabular-nums">{formatIDR(tb.totalDebit)}</TableCell>
              <TableCell className="text-right tabular-nums">{formatIDR(tb.totalCredit)}</TableCell>
            </TableRow>
          </TableBody>
        </Table>
      </Card>
    </>
  );
}
