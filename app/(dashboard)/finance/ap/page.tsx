import Link from "next/link";
import { Plus } from "lucide-react";
import { requirePagePermission } from "@/lib/auth/guards";
import { hasPermission } from "@/lib/auth/permissions";
import { withRLS } from "@/lib/db/with-rls";
import { apAging } from "@/lib/services/accounting/ap.service";
import { financeBranches, reportContext } from "@/lib/services/accounting/finance-page";
import { ReportFilters } from "@/components/finance/report-filters";
import { AgingTable } from "@/components/finance/ops/aging-table";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";

export const metadata = { title: "Payables aging" };

export default async function ApAgingPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requirePagePermission("finance:read");
  const ctx = reportContext(user, await searchParams);
  const asOf = ctx.to;
  const [aging, branches] = await withRLS(user, async (tx) => [await apAging(tx, { branchIds: ctx.branchIds, today: asOf }), await financeBranches(tx, user)] as const);

  return (
    <>
      <PageHeader
        title="Payables aging"
        description={`Unpaid vendor bills by days past due, as of ${asOf}.`}
        actions={
          hasPermission(user.roles, "finance:write") ? (
            <Button asChild size="sm">
              <Link href="/finance/ap/bills/new">
                <Plus /> New bill
              </Link>
            </Button>
          ) : null
        }
      />
      <ReportFilters branches={branches} branch={ctx.branch} asOf={asOf} />
      <AgingTable {...aging} partyLabel="Vendor" partyHref={(id) => `/finance/ap/vendors/${id}`} documentHref={(id) => `/finance/ap/bills/${id}`} />
    </>
  );
}
