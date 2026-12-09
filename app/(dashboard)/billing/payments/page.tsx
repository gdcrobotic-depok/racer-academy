import Link from "next/link";
import { branchWhere, requirePagePermission } from "@/lib/auth/guards";
import { withRLS } from "@/lib/db/with-rls";
import { PAYMENT_METHOD_LABEL, PAYMENT_STATUS_LABEL } from "@/lib/constants/billing";
import { addDaysToKey, DEFAULT_TIMEZONE, formatDateTime, zonedTimeToUtc } from "@/lib/utils/dates";
import { formatIDR, toRupiah } from "@/lib/utils/money";
import { paymentListQuerySchema } from "@/lib/validations/billing";
import { DateRangeFields } from "@/components/billing/date-range-fields";
import { PageHeader } from "@/components/layout/page-header";
import { Badge, type BadgeVariant } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export const metadata = { title: "Payments" };

const TONE: Record<string, BadgeVariant> = {
  SUCCEEDED: "success",
  PENDING: "info",
  FAILED: "destructive",
  EXPIRED: "outline",
  CANCELLED: "outline",
  REFUNDED: "warning",
};
const FILTERS = ["ALL", "SUCCEEDED", "PENDING", "FAILED"] as const;

export default async function PaymentsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requirePagePermission("billing:read");
  const { status, from, to } = paymentListQuerySchema.parse(await searchParams);

  // Day boundaries in WIB; a payment counts on the day it was paid (or created, if unpaid).
  const gte = from ? zonedTimeToUtc(from, 0, DEFAULT_TIMEZONE) : undefined;
  const lt = to ? zonedTimeToUtc(addDaysToKey(to, 1), 0, DEFAULT_TIMEZONE) : undefined;
  const range = gte || lt ? { ...(gte ? { gte } : {}), ...(lt ? { lt } : {}) } : null;

  const payments = await withRLS(user, (tx) =>
    tx.payment.findMany({
      where: {
        ...branchWhere(user, "billing:read"),
        ...(status === "ALL" ? {} : { status }),
        ...(range ? { OR: [{ paidAt: range }, { paidAt: null, createdAt: range }] } : {}),
      },
      orderBy: { createdAt: "desc" },
      take: range ? 1000 : 200,
      select: {
        id: true,
        amount: true,
        method: true,
        provider: true,
        status: true,
        orderId: true,
        paidAt: true,
        failureReason: true,
        createdAt: true,
        branch: { select: { code: true, timezone: true } },
        invoice: { select: { id: true, number: true, guardian: { select: { fullName: true } } } },
      },
    }),
  );
  const collected = payments.filter((p) => p.status === "SUCCEEDED").reduce((s, p) => s + toRupiah(p.amount), 0);
  const rangeQuery = `${from ? `&from=${from}` : ""}${to ? `&to=${to}` : ""}`;

  return (
    <>
      <PageHeader
        title="Payments"
        description={`${range ? `${from ?? "…"} to ${to ?? "…"}` : "Latest"} · ${payments.length} transaction(s) · ${formatIDR(collected)} collected in this view`}
        actions={FILTERS.map((f) => (
          <Button key={f} asChild size="sm" variant={f === status ? "secondary" : "ghost"}>
            <Link href={`/billing/payments?status=${f}${rangeQuery}`}>{f === "ALL" ? "All" : PAYMENT_STATUS_LABEL[f]}</Link>
          </Button>
        ))}
      />
      <form className="mb-4 flex flex-wrap items-end gap-2 rounded-lg border bg-card p-3">
        <input type="hidden" name="status" value={status} />
        <DateRangeFields from={from} to={to} />
        <Button type="submit" variant="secondary">
          Filter
        </Button>
        {range ? (
          <Button asChild variant="ghost">
            <Link href={`/billing/payments?status=${status}`}>Clear dates</Link>
          </Button>
        ) : null}
      </form>
      <Card className="py-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>When</TableHead>
              <TableHead>Invoice</TableHead>
              <TableHead>Method</TableHead>
              <TableHead className="text-right">Amount</TableHead>
              <TableHead>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {payments.length === 0 ? (
              <TableRow>
                <TableCell colSpan={5} className="h-24 text-center text-muted-foreground">
                  No payments.
                </TableCell>
              </TableRow>
            ) : (
              payments.map((p) => (
                <TableRow key={p.id}>
                  <TableCell>
                    {formatDateTime(p.paidAt ?? p.createdAt, p.branch.timezone, "en-GB")}
                    <span className="block font-mono text-xs text-muted-foreground">{p.orderId}</span>
                  </TableCell>
                  <TableCell>
                    <Link href={`/billing/invoices/${p.invoice.id}`} className="hover:underline">
                      {p.invoice.number}
                    </Link>
                    <span className="block text-xs text-muted-foreground">{p.invoice.guardian.fullName}</span>
                  </TableCell>
                  <TableCell>
                    {PAYMENT_METHOD_LABEL[p.method] ?? p.method}
                    <span className="block text-xs text-muted-foreground capitalize">{p.provider.toLowerCase()}</span>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{formatIDR(toRupiah(p.amount))}</TableCell>
                  <TableCell className="whitespace-normal">
                    <Badge variant={TONE[p.status] ?? "outline"}>{PAYMENT_STATUS_LABEL[p.status]}</Badge>
                    {p.failureReason ? <span className="mt-1 block max-w-56 text-xs text-muted-foreground">{p.failureReason}</span> : null}
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </Card>
    </>
  );
}
