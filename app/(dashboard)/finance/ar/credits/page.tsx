import Link from "next/link";
import { requirePagePermission } from "@/lib/auth/guards";
import { financeBranchIds } from "@/lib/auth/finance-scope";
import { hasPermission } from "@/lib/auth/permissions";
import { withRLS } from "@/lib/db/with-rls";
import { customerCredits, openInvoices } from "@/lib/services/accounting/ar.service";
import { cashAccountOptions } from "@/lib/services/accounting/cash.service";
import { dateKeyInZone, DEFAULT_TIMEZONE } from "@/lib/utils/dates";
import { formatIDR } from "@/lib/utils/money";
import { ArAdjustmentForm } from "@/components/finance/ops/ar-adjustment-form";
import { PageHeader } from "@/components/layout/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export const metadata = { title: "Customer credit" };

export default async function CustomerCreditPage() {
  const user = await requirePagePermission("finance:read");
  const branchIds = financeBranchIds(user);
  const canWrite = hasPermission(user.roles, "finance:write");
  const today = dateKeyInZone(new Date(), DEFAULT_TIMEZONE);

  const [credits, invoices, cashAccounts] = await withRLS(user, async (tx) => [
    await customerCredits(tx, { branchIds }),
    await openInvoices(tx, { branchIds }),
    await cashAccountOptions(tx),
  ] as const);
  const total = credits.reduce((s, c) => s + c.credit, 0);

  return (
    <>
      <PageHeader
        title="Customer credit"
        description={`${credits.length} parent(s) hold ${formatIDR(total)} of overpayments (liability "Deposit / Kelebihan Bayar"). Apply it to an open invoice or refund it.`}
      />
      {credits.length === 0 ? (
        <p className="text-sm text-muted-foreground">No parent has unused credit.</p>
      ) : (
        <div className="grid max-w-5xl gap-4 lg:grid-cols-2">
          {credits.map((c) => {
            const own = invoices.filter((i) => i.guardianId === c.id);
            return (
              <Card key={c.id}>
                <CardHeader>
                  <CardTitle className="flex items-baseline justify-between gap-2">
                    <Link href={`/finance/ar/customers/${c.id}`} className="hover:underline">
                      {c.fullName}
                    </Link>
                    <span className="tabular-nums">{formatIDR(c.credit)}</span>
                  </CardTitle>
                  <p className="text-sm text-muted-foreground">
                    {c.phone} · {own.length} open invoice(s)
                  </p>
                </CardHeader>
                {canWrite ? (
                  <CardContent>
                    <ArAdjustmentForm
                      today={today}
                      credit={{ guardianId: c.id, amount: c.credit }}
                      cashAccounts={cashAccounts}
                      invoices={own.map((i) => ({ id: i.id, label: `${i.number} · ${formatIDR(i.outstanding)}`, outstanding: i.outstanding, guardianId: c.id }))}
                      onlyKinds={["CREDIT_APPLICATION", "CREDIT_REFUND"]}
                    />
                  </CardContent>
                ) : null}
              </Card>
            );
          })}
        </div>
      )}
    </>
  );
}
