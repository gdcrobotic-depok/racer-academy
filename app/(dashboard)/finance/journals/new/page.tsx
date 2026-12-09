import { requirePagePermission } from "@/lib/auth/guards";
import { withRLS } from "@/lib/db/with-rls";
import { financeBranches } from "@/lib/services/accounting/finance-page";
import { loadAccounts } from "@/lib/services/accounting/reports.service";
import { dateKeyInZone, DEFAULT_TIMEZONE } from "@/lib/utils/dates";
import { GatewayPayoutForm } from "@/components/finance/gateway-payout-form";
import { JournalForm } from "@/components/finance/journal-form";
import { PageHeader } from "@/components/layout/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export const metadata = { title: "Manual journal" };

export default async function NewJournalPage() {
  const user = await requirePagePermission("finance:write");
  const [accounts, branches] = await withRLS(user, (tx) => Promise.all([loadAccounts(tx), financeBranches(tx, user)]));

  const postable = accounts.filter((a) => a.isPostable && a.isActive).map((a) => ({ id: a.id, label: `${a.code} · ${a.name}` }));
  const banks = accounts
    .filter((a) => a.isPostable && a.cashFlowCategory === "CASH_EQUIVALENT" && a.systemKey !== "GATEWAY_CLEARING")
    .map((a) => ({ id: a.id, label: `${a.code} · ${a.name}` }));
  const today = dateKeyInZone(new Date(), DEFAULT_TIMEZONE);

  return (
    <>
      <PageHeader title="Manual journal entry" description="For adjustments, opening balances, depreciation and corrections." />
      <div className="grid gap-6 xl:grid-cols-[1fr_22rem]">
        <JournalForm accounts={postable} branches={branches} today={today} />
        <Card className="h-fit">
          <CardHeader>
            <CardTitle>Gateway settlement</CardTitle>
            <CardDescription>
              When Midtrans/Xendit pays out to the bank: moves the gross amount out of gateway clearing and books the fee.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <GatewayPayoutForm banks={banks} branches={branches} today={today} />
          </CardContent>
        </Card>
      </div>
    </>
  );
}
