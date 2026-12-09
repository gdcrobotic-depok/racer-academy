import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { z } from "zod";
import { requirePagePermission } from "@/lib/auth/guards";
import { hasPermission } from "@/lib/auth/permissions";
import { withRLS } from "@/lib/db/with-rls";
import { JOURNAL_SOURCE_LABEL } from "@/lib/constants/finance";
import { getBill } from "@/lib/services/accounting/ap.service";
import { dateKeyOfDateColumn } from "@/lib/utils/dates";
import { formatIDR, toRupiah } from "@/lib/utils/money";
import { BillActions } from "@/components/finance/ops/bill-actions";
import { BillStatusBadge } from "@/components/finance/ops/bill-status-badge";
import { PageHeader } from "@/components/layout/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export const metadata = { title: "Bill" };

export default async function BillPage({ params }: { params: Promise<{ billId: string }> }) {
  const user = await requirePagePermission("finance:read");
  const billId = z.uuid().safeParse((await params).billId).data;
  if (!billId) notFound();
  const bill = await withRLS(user, (tx) => getBill(tx, billId));
  if (!bill) notFound();
  const canWrite = hasPermission(user.roles, "finance:write", bill.branchId);
  const total = toRupiah(bill.total);
  const paid = toRupiah(bill.amountPaid);

  return (
    <>
      <Link href="/finance/ap/bills" className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Bills
      </Link>
      <PageHeader
        title={`Bill ${bill.number}`}
        description={`${bill.vendor.name} · ${bill.branch.name} · billed ${dateKeyOfDateColumn(bill.billDate)} · due ${dateKeyOfDateColumn(bill.dueDate)}${
          bill.vendorInvoiceNo ? ` · vendor ref ${bill.vendorInvoiceNo}` : ""
        }`}
        actions={canWrite ? <BillActions billId={bill.id} number={bill.number} status={bill.status} paid={paid} /> : null}
      />
      <div className="mb-4 flex flex-wrap items-center gap-3 text-sm">
        <BillStatusBadge status={bill.status} />
        <span>
          Total <b className="tabular-nums">{formatIDR(total)}</b> · paid <b className="tabular-nums">{formatIDR(paid)}</b> · unpaid{" "}
          <b className="tabular-nums">{formatIDR(bill.status === "VOID" ? 0 : total - paid)}</b>
        </span>
        {bill.voidReason ? <span className="text-muted-foreground">Voided: {bill.voidReason}</span> : null}
      </div>
      <div className="grid gap-6 xl:grid-cols-[1fr_22rem]">
        <Card className="py-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Account</TableHead>
                <TableHead>Description</TableHead>
                <TableHead className="text-right">Amount</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {bill.lines.map((l) => (
                <TableRow key={l.id}>
                  <TableCell className="whitespace-normal">
                    <span className="font-mono text-xs">{l.account.code}</span> {l.account.name}
                  </TableCell>
                  <TableCell className="whitespace-normal">{l.description}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatIDR(toRupiah(l.amount))}</TableCell>
                </TableRow>
              ))}
              {toRupiah(bill.taxTotal) ? (
                <TableRow>
                  <TableCell colSpan={2}>PPN masukan</TableCell>
                  <TableCell className="text-right tabular-nums">{formatIDR(toRupiah(bill.taxTotal))}</TableCell>
                </TableRow>
              ) : null}
              <TableRow className="font-semibold">
                <TableCell colSpan={2}>Total</TableCell>
                <TableCell className="text-right tabular-nums">{formatIDR(total)}</TableCell>
              </TableRow>
            </TableBody>
          </Table>
          {bill.notes ? <p className="border-t px-4 py-3 text-sm text-muted-foreground">{bill.notes}</p> : null}
        </Card>
        <div className="grid h-fit gap-4">
          <Card className="gap-2">
            <CardHeader>
              <CardTitle>Payments</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-1 text-sm">
              {bill.allocations.length === 0 ? <p className="text-muted-foreground">None yet.</p> : null}
              {bill.allocations.map((a) => (
                <p key={a.billPayment.id} className={a.billPayment.status === "VOID" ? "line-through opacity-60" : ""}>
                  <span className="font-mono text-xs">{a.billPayment.number}</span> · {dateKeyOfDateColumn(a.billPayment.paymentDate)} ·{" "}
                  {a.billPayment.paymentAccount.name} · <b className="tabular-nums">{formatIDR(toRupiah(a.amount))}</b>
                </p>
              ))}
              {canWrite && (bill.status === "OPEN" || bill.status === "PARTIALLY_PAID") ? (
                <Link href="/finance/ap/payments" className="text-primary hover:underline">
                  Record a payment →
                </Link>
              ) : null}
            </CardContent>
          </Card>
          <Card className="gap-2">
            <CardHeader>
              <CardTitle>Journal entries</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-1 text-sm">
              {bill.journalEntries.length === 0 ? <p className="text-muted-foreground">Not posted (draft).</p> : null}
              {bill.journalEntries.map((j) => (
                <Link key={j.id} href={`/finance/journals/${j.id}`} className="hover:underline">
                  <span className="font-mono text-xs">{j.number}</span> · {JOURNAL_SOURCE_LABEL[j.sourceType] ?? j.sourceType}
                  {j.status === "REVERSED" ? " (reversed)" : ""}
                </Link>
              ))}
              <p className="mt-1 text-xs text-muted-foreground">
                Created by {bill.createdBy.fullName}
                {bill.approvedBy ? ` · approved by ${bill.approvedBy.fullName}` : ""}
              </p>
            </CardContent>
          </Card>
        </div>
      </div>
    </>
  );
}
