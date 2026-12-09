import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, FileDown } from "lucide-react";
import { z } from "zod";
import { requirePagePermission } from "@/lib/auth/guards";
import { hasPermission } from "@/lib/auth/permissions";
import { withRLS } from "@/lib/db/with-rls";
import { env } from "@/lib/env";
import { INVOICE_ITEM_LABEL, PAYMENT_METHOD_LABEL, PAYMENT_STATUS_LABEL } from "@/lib/constants/billing";
import { getInvoiceDetail } from "@/lib/services/billing/invoice.service";
import { outstandingOf } from "@/lib/services/billing/invoice-math";
import { dateKeyInZone, formatDateTime, formatShortDate } from "@/lib/utils/dates";
import { formatIDR, toRupiah } from "@/lib/utils/money";
import { InvoiceActions } from "@/components/billing/invoice-actions";
import { InvoiceStatusBadge } from "@/components/billing/invoice-status-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export const metadata = { title: "Invoice" };

export default async function InvoicePage({ params }: { params: Promise<{ invoiceId: string }> }) {
  const user = await requirePagePermission("billing:read");
  const { invoiceId } = await params;
  if (!z.uuid().safeParse(invoiceId).success) notFound();

  const inv = await withRLS(user, (tx) => getInvoiceDetail(tx, invoiceId));
  if (!inv) notFound();

  const tz = inv.branch.timezone;
  const total = toRupiah(inv.total);
  const paid = toRupiah(inv.amountPaid);
  const credited = toRupiah(inv.creditedAmount);
  const balance = outstandingOf(inv);
  const canWrite = hasPermission(user.roles, "billing:write", inv.branchId);

  return (
    <>
      <Link href="/billing/invoices" className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Invoices
      </Link>
      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-bold tracking-tight">{inv.status === "DRAFT" ? "Draft invoice" : inv.number}</h1>
            <InvoiceStatusBadge status={inv.status} />
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            {inv.branch.name} · issued {formatShortDate(inv.issueDate, "UTC", "en-GB")} · due {formatShortDate(inv.dueDate, "UTC", "en-GB")}
            {inv.subscription ? ` · ${inv.subscription.plan.name}` : ""}
            {inv.createdBy ? ` · by ${inv.createdBy.fullName}` : " · recurring"}
          </p>
          {inv.voidReason ? <p className="mt-1 text-sm text-destructive">Voided: {inv.voidReason}</p> : null}
        </div>
        <Button asChild variant="outline" size="sm">
          <a href={`/api/invoices/${inv.id}/pdf`} target="_blank" rel="noopener noreferrer">
            <FileDown /> PDF
          </a>
        </Button>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1.6fr_1fr]">
        <div className="grid content-start gap-6">
          <Card className="py-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Item</TableHead>
                  <TableHead className="text-right">Qty</TableHead>
                  <TableHead className="text-right">Price</TableHead>
                  <TableHead className="text-right">Discount</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {inv.items.map((it) => (
                  <TableRow key={it.id}>
                    <TableCell className="whitespace-normal">
                      {it.description}
                      <span className="block text-xs text-muted-foreground">{INVOICE_ITEM_LABEL[it.type]}</span>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{Number(it.quantity)}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatIDR(toRupiah(it.unitPrice))}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {toRupiah(it.discount) ? `-${formatIDR(toRupiah(it.discount))}` : "—"}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{formatIDR(toRupiah(it.amount))}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <CardContent className="ml-auto grid w-full max-w-xs gap-1.5 py-4 text-sm">
              <Row label="Subtotal" value={formatIDR(toRupiah(inv.subtotal))} />
              {toRupiah(inv.discountTotal) > 0 ? <Row label="Discount" value={`-${formatIDR(toRupiah(inv.discountTotal))}`} /> : null}
              {toRupiah(inv.taxTotal) > 0 ? <Row label="Tax" value={formatIDR(toRupiah(inv.taxTotal))} /> : null}
              <Row label="Total" value={formatIDR(total)} strong />
              <Row label="Paid" value={formatIDR(paid)} />
              {credited > 0 ? <Row label="Credited / written off" value={`-${formatIDR(credited)}`} /> : null}
              <Row label="Balance" value={formatIDR(balance)} strong />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Payments</CardTitle>
            </CardHeader>
            <CardContent>
              {inv.payments.length === 0 ? <p className="text-sm text-muted-foreground">No payment attempts yet.</p> : null}
              <ul className="divide-y text-sm">
                {inv.payments.map((p) => (
                  <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                    <div>
                      <p className="font-medium tabular-nums">
                        {formatIDR(toRupiah(p.amount))} · {PAYMENT_METHOD_LABEL[p.method] ?? p.method}
                        <span className="font-normal text-muted-foreground"> via {p.provider.toLowerCase()}</span>
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {p.orderId} · {formatDateTime(p.paidAt ?? p.createdAt, tz, "en-GB")}
                        {p.receivedBy ? ` · received by ${p.receivedBy.fullName}` : ""}
                      </p>
                      {p.failureReason ? <p className="text-xs text-destructive">{p.failureReason}</p> : null}
                    </div>
                    <Badge variant={p.status === "SUCCEEDED" ? "success" : p.status === "PENDING" ? "info" : "outline"}>
                      {PAYMENT_STATUS_LABEL[p.status]}
                    </Badge>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        </div>

        <div className="grid content-start gap-6">
          <Card>
            <CardHeader>
              <CardTitle>Bill to</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-1 text-sm">
              <p className="font-medium">{inv.guardian.fullName}</p>
              <p className="text-muted-foreground">{inv.guardian.phone}</p>
              {inv.guardian.email ? <p className="text-muted-foreground">{inv.guardian.email}</p> : null}
              {inv.student ? (
                <Link href={`/students/${inv.student.id}`} className="mt-2 hover:underline">
                  {inv.student.fullName} · {inv.student.studentCode}
                </Link>
              ) : null}
            </CardContent>
          </Card>
          {canWrite ? (
            <InvoiceActions
              invoiceId={inv.id}
              status={inv.status}
              balance={balance}
              payUrl={`${env.APP_URL}/pay/${inv.publicToken}`}
              today={dateKeyInZone(new Date(), tz)}
            />
          ) : null}
        </div>
      </div>
    </>
  );
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={`flex justify-between tabular-nums ${strong ? "font-semibold" : "text-muted-foreground"}`}>
      <span>{label}</span>
      <span>{value}</span>
    </div>
  );
}
