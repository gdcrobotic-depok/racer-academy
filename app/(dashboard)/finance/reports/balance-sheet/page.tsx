import { requirePagePermission } from "@/lib/auth/guards";
import { withRLS } from "@/lib/db/with-rls";
import { financeBranches, reportContext } from "@/lib/services/accounting/finance-page";
import { balanceSheetReport } from "@/lib/services/accounting/reports.service";
import { ReportFilters } from "@/components/finance/report-filters";
import { Amount, StatementSection, TotalRow } from "@/components/finance/statement";
import { PageHeader } from "@/components/layout/page-header";
import { Card, CardContent } from "@/components/ui/card";

export const metadata = { title: "Balance sheet" };

export default async function BalanceSheetPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requirePagePermission("finance:read");
  const ctx = reportContext(user, await searchParams);
  const asOf = ctx.to;

  const [report, branches] = await withRLS(user, (tx) =>
    Promise.all([balanceSheetReport(tx, { branchIds: ctx.branchIds, asOf }), financeBranches(tx, user)]),
  );
  const q = `from=2000-01-01&to=${asOf}${ctx.branch ? `&branch=${ctx.branch}` : ""}`;

  return (
    <>
      <PageHeader title="Balance sheet (Neraca)" description={`As of ${asOf}`} />
      <ReportFilters branches={branches} branch={ctx.branch} asOf={asOf} />
      {report.difference !== 0 ? (
        <p role="alert" className="mb-4 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm">
          The balance sheet is out of balance by <Amount value={report.difference} />. This should not happen with balanced
          journals — check the server log and the trial balance.
        </p>
      ) : null}
      <div className="grid max-w-5xl gap-6 lg:grid-cols-2">
        <Card>
          <CardContent>
            <table className="w-full">
              <StatementSection section={report.assets} ledgerQuery={q} />
              <TotalRow label="Total assets" value={report.assets.total} emphasis />
            </table>
          </CardContent>
        </Card>
        <Card>
          <CardContent>
            <table className="w-full">
              <StatementSection section={report.liabilities} ledgerQuery={q} />
              <StatementSection section={report.equity} ledgerQuery={q} />
              <tbody>
                <tr>
                  <td className="py-1.5 pl-4 text-sm">Current earnings (not yet closed to retained earnings)</td>
                  <td className="py-1.5 text-right text-sm">
                    <Amount value={report.unclosedEarnings} />
                  </td>
                </tr>
              </tbody>
              <TotalRow label="Total liabilities & equity" value={report.totalLiabilitiesAndEquity} emphasis />
            </table>
          </CardContent>
        </Card>
      </div>
    </>
  );
}
