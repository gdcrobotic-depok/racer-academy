import Link from "next/link";
import { requirePagePermission } from "@/lib/auth/guards";
import { hasPermission } from "@/lib/auth/permissions";
import { withRLS } from "@/lib/db/with-rls";
import { financeBranches, reportContext } from "@/lib/services/accounting/finance-page";
import { countUnposted } from "@/lib/services/accounting/ledger-sync.service";
import { cashBalance } from "@/lib/services/accounting/report-math";
import {
  arAging,
  loadAccounts,
  monthlyTrend,
  profitAndLossReport,
  sumsByAccount,
} from "@/lib/services/accounting/reports.service";
import { naturalBalance } from "@/lib/services/accounting/report-math";
import { formatIDR } from "@/lib/utils/money";
import { RankedBarChart } from "@/components/finance/charts/ranked-bar-chart";
import { RevenueExpenseChart } from "@/components/finance/charts/revenue-expense-chart";
import { ReportFilters } from "@/components/finance/report-filters";
import { SyncLedgerButton } from "@/components/finance/sync-ledger-button";
import { PageHeader } from "@/components/layout/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export const metadata = { title: "Finance" };

export default async function FinanceOverviewPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requirePagePermission("finance:read");
  // Period KPIs follow the date filter (default: this month to date); balances are as of today.
  const ctx = reportContext(user, await searchParams);
  const scope = { branchIds: ctx.branchIds };
  const yearStart = `${ctx.today.slice(0, 4)}-01-01`;
  const isMonthToDate = ctx.from === `${ctx.today.slice(0, 7)}-01` && ctx.to === ctx.today;
  const period = isMonthToDate ? "this month" : `${ctx.from} – ${ctx.to}`;

  const [data, unposted, branches] = await Promise.all([
    withRLS(user, async (tx) => {
      const [accounts, cumulative, mtd, ytd, trend, aging] = await Promise.all([
        loadAccounts(tx),
        sumsByAccount(tx, { ...scope, to: ctx.today }),
        profitAndLossReport(tx, { ...scope, from: ctx.from, to: ctx.to }),
        profitAndLossReport(tx, { ...scope, from: yearStart, to: ctx.today }),
        monthlyTrend(tx, { ...scope, endMonth: ctx.today.slice(0, 7), months: 12 }),
        arAging(tx, { ...scope, today: ctx.today }),
      ]);
      const balanceOf = (systemKey: string) => {
        const a = accounts.find((x) => x.systemKey === systemKey);
        return a ? naturalBalance(a.normalBalance, cumulative.get(a.id) ?? { debit: 0, credit: 0 }) : 0;
      };
      return {
        mtd,
        ytd,
        trend,
        aging,
        cash: cashBalance(accounts, cumulative),
        receivables: balanceOf("AR_TUITION"),
        deferred: balanceOf("DEFERRED_TUITION"),
        customerCredit: balanceOf("CUSTOMER_CREDIT"),
      };
    }),
    countUnposted(),
    withRLS(user, (tx) => financeBranches(tx, user)),
  ]);

  const mtdExpenses = data.mtd.netRevenue - data.mtd.netIncome + data.mtd.sections.otherIncome.total;
  const revenueMix = data.ytd.sections.revenue.lines.map((l) => ({ label: l.name, value: l.amount }));

  return (
    <>
      <PageHeader
        title="Finance overview"
        description="Figures come from posted journal entries. Billing and expenses are posted automatically."
        actions={hasPermission(user.roles, "finance:write") ? <SyncLedgerButton pending={unposted.total} /> : null}
      />

      {unposted.total > 0 ? (
        <p className="mb-4 rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm">
          ⚠ {unposted.total} document(s) not yet in the ledger ({unposted.invoices} invoices, {unposted.payments} payments,{" "}
          {unposted.refunds + unposted.voids} refunds/voids, {unposted.expenses} expenses, {unposted.schools} school documents). They post automatically every 15 minutes.
        </p>
      ) : null}

      <ReportFilters branches={branches} branch={ctx.branch} from={ctx.from} to={ctx.to} />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi label={`Net revenue · ${period}`} value={data.mtd.netRevenue} />
        <Kpi label={`Expenses · ${period}`} value={mtdExpenses} />
        <Kpi label={`Net income · ${period}`} value={data.mtd.netIncome} tone={data.mtd.netIncome < 0 ? "bad" : undefined} />
        <Kpi label="Cash & bank (incl. gateway clearing)" value={data.cash} />
        <Kpi label="Receivables" value={data.receivables} href="/billing/invoices?status=OVERDUE" />
        <Kpi label="Deferred tuition (unearned)" value={data.deferred} />
        <Kpi label="Customer credit (overpaid)" value={data.customerCredit} tone={data.customerCredit > 0 ? "warn" : undefined} />
        <Kpi label="Net income · year to date" value={data.ytd.netIncome} tone={data.ytd.netIncome < 0 ? "bad" : undefined} />
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-[1.6fr_1fr]">
        <Card>
          <CardHeader>
            <CardTitle>Revenue vs expenses · last 12 months</CardTitle>
            <CardDescription>Revenue net of discounts; expenses include cost of service.</CardDescription>
          </CardHeader>
          <CardContent>
            <RevenueExpenseChart data={data.trend} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Receivables aging</CardTitle>
            <CardDescription>Outstanding invoice balances by days past due.</CardDescription>
          </CardHeader>
          <CardContent>
            <RankedBarChart
              sort={false}
              ariaLabel="Receivables by days past due"
              data={data.aging.map((b) => ({ label: b.label, value: b.amount, detail: `${b.count} invoice(s)` }))}
            />
          </CardContent>
        </Card>
      </div>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle>Revenue mix · year to date</CardTitle>
          <CardDescription>
            Gross revenue by account. <Link href="/finance/reports/profit-loss" className="text-primary hover:underline">Full P&amp;L</Link>
          </CardDescription>
        </CardHeader>
        <CardContent>
          <RankedBarChart ariaLabel="Revenue by account, year to date" data={revenueMix} />
        </CardContent>
      </Card>
    </>
  );
}

function Kpi({ label, value, tone, href }: { label: string; value: number; tone?: "bad" | "warn"; href?: string }) {
  const body = (
    <Card className="gap-1 py-4">
      <CardHeader className="px-4">
        <CardDescription>{label}</CardDescription>
        <CardTitle className={`text-2xl ${tone === "bad" ? "text-destructive" : ""}`}>
          {tone === "warn" ? "⚠ " : ""}
          {formatIDR(value)}
        </CardTitle>
      </CardHeader>
    </Card>
  );
  return href ? (
    <Link href={href} className="block transition-opacity hover:opacity-80">
      {body}
    </Link>
  ) : (
    body
  );
}
