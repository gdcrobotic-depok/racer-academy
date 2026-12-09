import Link from "next/link";
import { FileDown, FileSpreadsheet } from "lucide-react";
import { requirePagePermission } from "@/lib/auth/guards";
import { withRLS } from "@/lib/db/with-rls";
import { P_AND_L_VIEWS, type PnlView } from "@/lib/constants/finance";
import { financeBranches, reportContext } from "@/lib/services/accounting/finance-page";
import { buildPnlView } from "@/lib/services/accounting/pnl.service";
import { ReportFilters } from "@/components/finance/report-filters";
import { PnlTableView } from "@/components/finance/pnl-table";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { cn } from "@/lib/utils/cn";

export const metadata = { title: "Profit & loss" };

const VIEW_LABEL: Record<PnlView, string> = {
  single: "Period",
  compare: "Compare periods",
  monthly: "By month",
  branch: "By branch",
};

export default async function ProfitLossPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requirePagePermission("finance:read");
  const raw = await searchParams;
  const ctx = reportContext(user, raw);
  const view: PnlView = (P_AND_L_VIEWS as readonly string[]).includes(String(raw.view)) ? (raw.view as PnlView) : "single";
  const thisYear = Number(ctx.today.slice(0, 4));
  const year = Number(raw.year) >= 2000 && Number(raw.year) <= 2100 ? Number(raw.year) : Number(ctx.to.slice(0, 4));

  const { result, branches, scoped } = await withRLS(user, async (tx) => {
    const branches = await financeBranches(tx, user);
    const scoped = ctx.branchIds ? branches.filter((b) => ctx.branchIds!.includes(b.id)) : branches;
    const result = await buildPnlView(tx, { view, from: ctx.from, to: ctx.to, year, branchIds: ctx.branchIds, branches: scoped });
    return { result, branches, scoped };
  });

  const params = new URLSearchParams({ from: ctx.from, to: ctx.to, view, year: String(year), ...(ctx.branch ? { branch: ctx.branch } : {}) });
  const ledgerQuery = view === "monthly" ? `from=${year}-01-01&to=${year}-12-31` : `from=${ctx.from}&to=${ctx.to}`;
  const tabHref = (v: PnlView) => {
    const p = new URLSearchParams(params);
    p.set("view", v);
    return `/finance/reports/profit-loss?${p}`;
  };

  return (
    <>
      <PageHeader
        title={result.title}
        description={result.subtitle}
        actions={
          <>
            <Button asChild variant="outline" size="sm">
              <a href={`/api/finance/reports/profit-loss?${params}&format=xlsx`}>
                <FileSpreadsheet /> Excel
              </a>
            </Button>
            <Button asChild variant="outline" size="sm">
              <a href={`/api/finance/reports/profit-loss?${params}&format=pdf`}>
                <FileDown /> PDF
              </a>
            </Button>
          </>
        }
      />
      <nav aria-label="Layout" className="mb-4 flex flex-wrap gap-1">
        {P_AND_L_VIEWS.map((v) => (
          <Link
            key={v}
            href={tabHref(v)}
            aria-current={v === view ? "page" : undefined}
            className={cn(
              "rounded-full border px-3 py-1 text-sm",
              v === view ? "border-primary bg-accent font-medium text-accent-foreground" : "hover:bg-muted",
            )}
          >
            {VIEW_LABEL[v]}
          </Link>
        ))}
      </nav>
      {view === "monthly" ? (
        <form className="mb-6 flex flex-wrap items-end gap-3 rounded-lg border bg-card p-3">
          <input type="hidden" name="view" value="monthly" />
          <div className="grid gap-1.5">
            <Label htmlFor="year">Year</Label>
            <div className="w-32">
              <NativeSelect id="year" name="year" defaultValue={String(year)}>
                {Array.from({ length: 6 }, (_, i) => thisYear - i).map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </NativeSelect>
            </div>
          </div>
          {branches.length > 1 ? (
            <div className="grid gap-1.5">
              <Label htmlFor="branch">Branch</Label>
              <div className="w-48">
                <NativeSelect id="branch" name="branch" defaultValue={ctx.branch ?? ""}>
                  <option value="">All branches</option>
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
            Apply
          </Button>
        </form>
      ) : (
        <ReportFilters
          branches={view === "branch" ? [] : branches}
          branch={ctx.branch}
          from={ctx.from}
          to={ctx.to}
          extra={<input type="hidden" name="view" value={view} />}
        />
      )}
      <Card className={view === "single" ? "max-w-3xl" : undefined}>
        <CardContent>
          {view === "branch" && scoped.length === 0 ? (
            <p className="text-sm text-muted-foreground">No branches in scope.</p>
          ) : (
            <PnlTableView table={result.table} ledgerQuery={ledgerQuery} />
          )}
        </CardContent>
      </Card>
    </>
  );
}
