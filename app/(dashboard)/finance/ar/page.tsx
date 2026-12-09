import { requirePagePermission } from "@/lib/auth/guards";
import { withRLS } from "@/lib/db/with-rls";
import { arAgingDetail } from "@/lib/services/accounting/ar.service";
import { financeBranches, reportContext } from "@/lib/services/accounting/finance-page";
import { ReportFilters } from "@/components/finance/report-filters";
import { AgingTable } from "@/components/finance/ops/aging-table";
import { PageHeader } from "@/components/layout/page-header";

export const metadata = { title: "Receivables aging" };

export default async function ArAgingPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requirePagePermission("finance:read");
  const ctx = reportContext(user, await searchParams);
  const asOf = ctx.to;
  const [aging, branches] = await withRLS(user, async (tx) => [await arAgingDetail(tx, { branchIds: ctx.branchIds, today: asOf }), await financeBranches(tx, user)] as const);

  return (
    <>
      <PageHeader
        title="Receivables aging"
        description={`Open invoices by parent and days past due, as of ${asOf}. Balances are after payments, credit notes, write-offs and applied credit.`}
      />
      <ReportFilters branches={branches} branch={ctx.branch} asOf={asOf} />
      <AgingTable
        {...aging}
        partyLabel="Parent"
        partyHref={(id) => `/finance/ar/customers/${id}`}
        documentHref={(id) => `/billing/invoices/${id}`}
      />
    </>
  );
}
