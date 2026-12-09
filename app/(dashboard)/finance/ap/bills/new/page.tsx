import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { requirePagePermission } from "@/lib/auth/guards";
import { branchScope } from "@/lib/auth/permissions";
import { withRLS } from "@/lib/db/with-rls";
import { listVendors } from "@/lib/services/accounting/ap.service";
import { billAccountOptions } from "@/lib/services/accounting/ap-page";
import { dateKeyInZone, DEFAULT_TIMEZONE } from "@/lib/utils/dates";
import { BillForm } from "@/components/finance/ops/bill-form";
import { PageHeader } from "@/components/layout/page-header";

export const metadata = { title: "New bill" };

export default async function NewBillPage() {
  const user = await requirePagePermission("finance:write");
  const scope = branchScope(user.roles, "finance:write");
  const [vendors, accounts, branches] = await withRLS(user, async (tx) => [
    await listVendors(tx),
    await billAccountOptions(tx),
    await tx.branch.findMany({
      where: { isActive: true, ...(scope.all ? {} : { id: { in: scope.branchIds } }) },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
  ] as const);

  return (
    <>
      <Link href="/finance/ap/bills" className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Bills
      </Link>
      <PageHeader title="New vendor bill" description="Record a supplier invoice. Approving posts it to accounts payable; pay it later from Payables → Payments." />
      {vendors.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Add a vendor first under{" "}
          <Link href="/finance/ap/vendors" className="text-primary hover:underline">
            Vendors
          </Link>
          .
        </p>
      ) : (
        <BillForm
          branches={branches}
          accounts={accounts}
          today={dateKeyInZone(new Date(), DEFAULT_TIMEZONE)}
          vendors={vendors.map((v) => ({ id: v.id, label: `${v.name} (${v.code})`, paymentTermDays: v.paymentTermDays, defaultAccountId: v.defaultAccountId }))}
        />
      )}
    </>
  );
}
