import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, FileDown } from "lucide-react";
import { z } from "zod";
import { requirePagePermission } from "@/lib/auth/guards";
import { hasPermission } from "@/lib/auth/permissions";
import { withRLS } from "@/lib/db/with-rls";
import { JOURNAL_SOURCE_LABEL } from "@/lib/constants/finance";
import { SCHOOL_INVOICE_STATUS_LABEL, SCHOOL_INVOICE_STATUS_TONE } from "@/lib/constants/schools";
import { cashAccountOptions } from "@/lib/services/accounting/cash.service";
import { getSchoolInvoice } from "@/lib/services/schools/school-billing.service";
import { todayKey } from "@/lib/services/schools/school-page";
import { dateKeyOfDateColumn } from "@/lib/utils/dates";
import { formatIDR, toRupiah } from "@/lib/utils/money";
import { PageHeader } from "@/components/layout/page-header";
import { SchoolPaymentForm, VoidSchoolDocButton } from "@/components/schools/billing-forms";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export const metadata = { title: "School invoice" };

export default async function SchoolInvoicePage({ params }: { params: Promise<{ invoiceId: string }> }) {
  const user = await requirePagePermission("billing:read");
  const invoiceId = z.uuid().safeParse((await params).invoiceId).data;
  if (!invoiceId) notFound();
  const inv = await withRLS(user, (tx) => getSchoolInvoice(tx, invoiceId));
  if (!inv) notFound();
  const canBill = hasPermission(user.roles, "billing:write", inv.branchId);
  const canReceive = hasPermission(user.roles, "finance:write", inv.branchId);
  const accounts = canReceive ? await withRLS(user, (tx) => cashAccountOptions(tx)) : [];
  const total = toRupiah(inv.total);
  const paid = toRupiah(inv.amountPaid);
  const outstanding = inv.status === "VOID" ? 0 : total - paid;
  const postedPayments = inv.payments.filter((p) => p.status === "POSTED");

  return (
    <>
      <Link href="/schools/billing" className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> School billing
      </Link>
      <PageHeader
        title={`Invoice ${inv.number}`}
        description={`${inv.school.name} · issued ${dateKeyOfDateColumn(inv.issueDate)} · due ${dateKeyOfDateColumn(inv.dueDate)}${inv.contract ? ` · ${inv.contract.number}` : ""}`}
        actions={
          <div className="flex gap-2">
            <Button asChild size="sm" variant="outline">
              <a href={`/api/schools/invoices/${inv.id}/pdf`} target="_blank" rel="noopener noreferrer">
                <FileDown /> PDF
              </a>
            </Button>
            {canBill && inv.status !== "VOID" && postedPayments.length === 0 ? <VoidSchoolDocButton kind="invoice" id={inv.id} label={inv.number} /> : null}
          </div>
        }
      />
      <div className="mb-4 flex flex-wrap items-center gap-3 text-sm">
        <Badge variant={SCHOOL_INVOICE_STATUS_TONE[inv.status]}>{SCHOOL_INVOICE_STATUS_LABEL[inv.status]}</Badge>
        <span>
          Total <b className="tabular-nums">{formatIDR(total)}</b> · settled <b className="tabular-nums">{formatIDR(paid)}</b> · owed <b className="tabular-nums">{formatIDR(outstanding)}</b>
        </span>
        {inv.voidReason ? <span className="text-muted-foreground">Voided: {inv.voidReason}</span> : null}
      </div>
      <div className="grid gap-6 xl:grid-cols-[1fr_26rem]">
        <div className="grid content-start gap-6">
          <Card className="py-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Description</TableHead>
                  <TableHead className="text-right">Qty</TableHead>
                  <TableHead className="text-right">Price</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {inv.lines.map((l) => (
                  <TableRow key={l.id}>
                    <TableCell className="whitespace-normal">{l.description}</TableCell>
                    <TableCell className="text-right tabular-nums">{l.quantity}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatIDR(toRupiah(l.unitPrice))}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatIDR(toRupiah(l.amount))}</TableCell>
                  </TableRow>
                ))}
                {toRupiah(inv.taxAmount) ? (
                  <TableRow>
                    <TableCell colSpan={3}>PPN</TableCell>
                    <TableCell className="text-right tabular-nums">{formatIDR(toRupiah(inv.taxAmount))}</TableCell>
                  </TableRow>
                ) : null}
                <TableRow className="font-semibold">
                  <TableCell colSpan={3}>Total</TableCell>
                  <TableCell className="text-right tabular-nums">{formatIDR(total)}</TableCell>
                </TableRow>
              </TableBody>
            </Table>
            {inv.notes ? <p className="border-t px-4 py-3 text-sm text-muted-foreground">{inv.notes}</p> : null}
          </Card>
          <Card className="gap-2">
            <CardHeader>
              <CardTitle>Payments</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-2 text-sm">
              {inv.payments.length === 0 ? <p className="text-muted-foreground">None yet.</p> : null}
              {inv.payments.map((p) => (
                <div key={p.id} className={`flex flex-wrap items-center justify-between gap-2 ${p.status === "VOID" ? "opacity-60" : ""}`}>
                  <span>
                    <span className="font-mono text-xs">{p.number}</span> · {dateKeyOfDateColumn(p.paymentDate)} · {p.depositAccount.name}
                    {p.reference ? ` · ${p.reference}` : ""}
                    {p.status === "VOID" ? ` · void: ${p.voidReason}` : ""}
                    <span className="block text-xs text-muted-foreground tabular-nums">
                      {formatIDR(toRupiah(p.amount))} received{toRupiah(p.withholdingAmount) ? ` + ${formatIDR(toRupiah(p.withholdingAmount))} PPh 23 withheld` : ""}
                    </span>
                  </span>
                  {canReceive && p.status === "POSTED" ? <VoidSchoolDocButton kind="payment" id={p.id} label={p.number} /> : null}
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
        <div className="grid content-start gap-6">
          {canReceive && outstanding > 0 ? (
            <Card>
              <CardHeader>
                <CardTitle>Record a payment</CardTitle>
              </CardHeader>
              <CardContent>
                <SchoolPaymentForm invoiceId={inv.id} outstanding={outstanding} accounts={accounts} today={todayKey()} />
              </CardContent>
            </Card>
          ) : outstanding > 0 ? (
            <p className="text-sm text-muted-foreground">Finance records school payments.</p>
          ) : null}
          <Card className="gap-2">
            <CardHeader>
              <CardTitle>Bill to</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-0.5 text-sm">
              <Link href={`/schools/${inv.school.id}`} className="font-medium hover:underline">
                {inv.school.name}
              </Link>
              {inv.school.contacts[0] ? (
                <span className="text-muted-foreground">
                  {inv.school.contacts[0].fullName}
                  {inv.school.contacts[0].position ? `, ${inv.school.contacts[0].position}` : ""}
                </span>
              ) : null}
              <span className="text-muted-foreground">{[inv.school.address, inv.school.city].filter(Boolean).join(", ")}</span>
              {inv.school.npwp ? <span className="text-muted-foreground">NPWP {inv.school.npwp}</span> : null}
            </CardContent>
          </Card>
          {hasPermission(user.roles, "finance:read") ? (
            <Card className="gap-2">
              <CardHeader>
                <CardTitle>Journal entries</CardTitle>
              </CardHeader>
              <CardContent className="grid gap-1 text-sm">
                {inv.journalEntries.length === 0 ? <p className="text-muted-foreground">Posting within a few minutes.</p> : null}
                {inv.journalEntries.map((j) => (
                  <Link key={j.id} href={`/finance/journals/${j.id}`} className="hover:underline">
                    <span className="font-mono text-xs">{j.number}</span> · {JOURNAL_SOURCE_LABEL[j.sourceType] ?? j.sourceType}
                    {j.status === "REVERSED" ? " (reversed)" : ""}
                  </Link>
                ))}
              </CardContent>
            </Card>
          ) : null}
        </div>
      </div>
    </>
  );
}
