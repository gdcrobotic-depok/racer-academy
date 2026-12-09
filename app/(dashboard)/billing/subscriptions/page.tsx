import Link from "next/link";
import { branchWhere, requirePagePermission } from "@/lib/auth/guards";
import { hasPermission } from "@/lib/auth/permissions";
import { withRLS } from "@/lib/db/with-rls";
import { BILLING_CYCLE_LABEL, SUBSCRIPTION_STATUS_LABEL } from "@/lib/constants/billing";
import { listSubscriptions } from "@/lib/services/billing/subscription.service";
import { formatShortDate } from "@/lib/utils/dates";
import { formatIDR, toRupiah } from "@/lib/utils/money";
import { subscriptionListQuerySchema } from "@/lib/validations/billing";
import { DateRangeFields } from "@/components/billing/date-range-fields";
import { SubscriptionActions } from "@/components/billing/subscription-actions";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export const metadata = { title: "Subscriptions" };
const STATUSES = ["ACTIVE", "PAUSED", "CANCELLED", "ENDED"] as const;


export default async function SubscriptionsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requirePagePermission("billing:read");
  const { status, from, to, dateBy } = subscriptionListQuerySchema.parse(await searchParams);
  const subs = await withRLS(user, (tx) => listSubscriptions(tx, branchWhere(user, "billing:read"), status, { from, to, dateBy }));
  const canWrite = hasPermission(user.roles, "billing:write");
  const rangeQuery = from || to ? `${from ? `&from=${from}` : ""}${to ? `&to=${to}` : ""}&dateBy=${dateBy}` : "";

  return (
    <>
      <PageHeader
        title="Subscriptions"
        description={`Set up from a student's page. Invoices are issued automatically 7 days before each period.${
          from || to ? ` · ${dateBy === "next" ? "next invoice" : "started"} ${from ?? "…"} to ${to ?? "…"}: ${subs.length}` : ""
        }`}
        actions={STATUSES.map((s) => (
          <Button key={s} asChild size="sm" variant={s === status ? "secondary" : "ghost"}>
            <Link href={`/billing/subscriptions?status=${s}${rangeQuery}`}>{SUBSCRIPTION_STATUS_LABEL[s]}</Link>
          </Button>
        ))}
      />
      <form className="mb-4 flex flex-wrap items-end gap-2 rounded-lg border bg-card p-3">
        <input type="hidden" name="status" value={status} />
        <DateRangeFields
          from={from}
          to={to}
          basis={{
            name: "dateBy",
            value: dateBy,
            options: [
              { value: "start", label: "Start date" },
              { value: "next", label: "Next invoice" },
            ],
          }}
        />
        <Button type="submit" variant="secondary">
          Filter
        </Button>
        {from || to ? (
          <Button asChild variant="ghost">
            <Link href={`/billing/subscriptions?status=${status}`}>Clear dates</Link>
          </Button>
        ) : null}
      </form>
      <Card className="py-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Student</TableHead>
              <TableHead>Plan</TableHead>
              <TableHead className="text-right">Price</TableHead>
              <TableHead>Next invoice</TableHead>
              <TableHead>Payer</TableHead>
              <TableHead>Status</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {subs.length === 0 ? (
              <TableRow>
                <TableCell colSpan={7} className="h-24 text-center text-muted-foreground">
                  No {SUBSCRIPTION_STATUS_LABEL[status].toLowerCase()} subscriptions.
                </TableCell>
              </TableRow>
            ) : (
              subs.map((s) => {
                const price = toRupiah(s.priceOverride ?? s.plan.price);
                const discount = Number(s.discountPercent);
                return (
                  <TableRow key={s.id}>
                    <TableCell>
                      <Link href={`/students/${s.enrollment.student.id}`} className="font-medium hover:underline">
                        {s.enrollment.student.fullName}
                      </Link>
                      <span className="block text-xs text-muted-foreground">
                        {s.enrollment.batch.course.name} · {s.enrollment.batch.code}
                      </span>
                    </TableCell>
                    <TableCell>
                      {s.plan.name}
                      <span className="block text-xs text-muted-foreground">{BILLING_CYCLE_LABEL[s.plan.cycle]}</span>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatIDR(price)}
                      {discount > 0 ? <span className="block text-xs text-muted-foreground">−{discount}%</span> : null}
                    </TableCell>
                    <TableCell>{s.status === "ACTIVE" ? formatShortDate(s.nextBillingDate, "UTC", "en-GB") : "—"}</TableCell>
                    <TableCell>{s.guardian.fullName}</TableCell>
                    <TableCell>
                      <Badge variant={s.status === "ACTIVE" ? "success" : "outline"}>{SUBSCRIPTION_STATUS_LABEL[s.status]}</Badge>
                    </TableCell>
                    <TableCell>{canWrite ? <SubscriptionActions subscriptionId={s.id} status={s.status} /> : null}</TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </Card>
    </>
  );
}
