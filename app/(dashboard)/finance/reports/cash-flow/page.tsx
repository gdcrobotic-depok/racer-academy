import { requirePagePermission } from "@/lib/auth/guards";
import { withRLS } from "@/lib/db/with-rls";
import { financeBranches, reportContext } from "@/lib/services/accounting/finance-page";
import { cashFlowReport } from "@/lib/services/accounting/reports.service";
import { ReportFilters } from "@/components/finance/report-filters";
import { Amount, StatementSection, TotalRow } from "@/components/finance/statement";
import { PageHeader } from "@/components/layout/page-header";
import { Card, CardContent } from "@/components/ui/card";

export const metadata = { title: "Cash flow" };

export default async function CashFlowPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requirePagePermission("finance:read");
  const ctx = reportContext(user, await searchParams);

  const [report, branches] = await withRLS(user, (tx) =>
    Promise.all([cashFlowReport(tx, { branchIds: ctx.branchIds, from: ctx.from, to: ctx.to }), financeBranches(tx, user)]),
  );
  const q = `from=${ctx.from}&to=${ctx.to}${ctx.branch ? `&branch=${ctx.branch}` : ""}`;

  return (
    <>
      <PageHeader title="Cash flow (Arus Kas)" description={`Indirect method · ${ctx.from} to ${ctx.to}`} />
      <ReportFilters branches={branches} branch={ctx.branch} from={ctx.from} to={ctx.to} />
      {report.reconciliationDifference !== 0 ? (
        <p role="alert" className="mb-4 rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm">
          ⚠ Cash flow does not reconcile to the cash accounts by <Amount value={report.reconciliationDifference} />. An account
          probably has the wrong cash-flow category in the chart of accounts.
        </p>
      ) : null}
      <Card className="max-w-3xl">
        <CardContent>
          <table className="w-full">
            <tbody>
              <tr>
                <th colSpan={2} className="pt-5 pb-1 text-left text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                  Operating activities
                </th>
              </tr>
              <tr>
                <td className="py-1.5 pl-4 text-sm">Net income</td>
                <td className="py-1.5 text-right text-sm">
                  <Amount value={report.netIncome} />
                </td>
              </tr>
            </tbody>
            <StatementSection section={report.operating} ledgerQuery={q} />
            <TotalRow label="Net cash from operating activities" value={report.operatingTotal} />
            <StatementSection section={report.investing} ledgerQuery={q} />
            <StatementSection section={report.financing} ledgerQuery={q} />
            <TotalRow label="Net change in cash" value={report.netChange} emphasis />
            <tbody>
              <tr>
                <td className="py-1.5 pl-2 text-sm text-muted-foreground">Cash at {ctx.from}</td>
                <td className="py-1.5 pr-2 text-right text-sm">
                  <Amount value={report.openingCash} />
                </td>
              </tr>
              <tr>
                <td className="py-1.5 pl-2 text-sm text-muted-foreground">Cash at {ctx.to}</td>
                <td className="py-1.5 pr-2 text-right text-sm">
                  <Amount value={report.closingCash} />
                </td>
              </tr>
            </tbody>
          </table>
          <p className="mt-4 text-xs text-muted-foreground">
            Cash includes petty cash, bank and the payment-gateway clearing account (money collected but not yet settled to the bank).
          </p>
        </CardContent>
      </Card>
    </>
  );
}
