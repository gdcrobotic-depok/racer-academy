import Link from "next/link";
import { requirePagePermission } from "@/lib/auth/guards";
import { branchScope, hasPermission } from "@/lib/auth/permissions";
import { withRLS } from "@/lib/db/with-rls";
import { listBillPayments, listVendors, openBillsByVendor } from "@/lib/services/accounting/ap.service";
import { cashAccountOptions } from "@/lib/services/accounting/cash.service";
import { financeBranches, reportContext } from "@/lib/services/accounting/finance-page";
import { dateKeyOfDateColumn } from "@/lib/utils/dates";
import { formatIDR, toRupiah } from "@/lib/utils/money";
import { BillPaymentForm } from "@/components/finance/ops/bill-payment-form";
import { VoidDocumentButton } from "@/components/finance/ops/void-document-button";
import { ReportFilters } from "@/components/finance/report-filters";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export const metadata = { title: "Vendor payments" };

export default async function BillPaymentsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requirePagePermission("finance:read");
  const ctx = reportContext(user, await searchParams);
  const canWrite = hasPermission(user.roles, "finance:write");
  const writeScope = branchScope(user.roles, "finance:write");

  const [payments, vendors, openBills, cashAccounts, branches] = await withRLS(user, async (tx) => [
    await listBillPayments(tx, { branchIds: ctx.branchIds, from: ctx.from, to: ctx.to }),
    await listVendors(tx),
    canWrite ? await openBillsByVendor(tx, { branchIds: ctx.branchIds }) : [],
    await cashAccountOptions(tx),
    await financeBranches(tx, user),
  ] as const);
  const writeBranches = branches.filter((b) => writeScope.all || writeScope.branchIds.includes(b.id));
  const paid = payments.filter((p) => p.status === "POSTED").reduce((s, p) => s + toRupiah(p.amount), 0);

  return (
    <>
      <PageHeader title="Vendor payments" description={`${formatIDR(paid)} paid to vendors in this range`} />
      <ReportFilters branches={branches} branch={ctx.branch} from={ctx.from} to={ctx.to} />
      <div className="grid gap-6 xl:grid-cols-[1fr_26rem]">
        <Card className="py-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead>Vendor</TableHead>
                <TableHead>Bills</TableHead>
                <TableHead className="text-right">Amount</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {payments.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} className="h-24 text-center text-muted-foreground">
                    No vendor payments in this range.
                  </TableCell>
                </TableRow>
              ) : (
                payments.map((p) => (
                  <TableRow key={p.id} className={p.status === "VOID" ? "opacity-60" : ""}>
                    <TableCell>
                      {dateKeyOfDateColumn(p.paymentDate)}
                      <span className="block font-mono text-xs text-muted-foreground">{p.number}</span>
                    </TableCell>
                    <TableCell className="whitespace-normal">
                      <Link href={`/finance/ap/vendors/${p.vendor.id}`} className="hover:underline">
                        {p.vendor.name}
                      </Link>
                      <span className="block text-xs text-muted-foreground">
                        from {p.paymentAccount.name}
                        {p.reference ? ` · ${p.reference}` : ""}
                      </span>
                      {p.status === "VOID" ? <Badge variant="outline">Void: {p.voidReason}</Badge> : null}
                    </TableCell>
                    <TableCell className="whitespace-normal text-xs">
                      {p.allocations.map((a) => (
                        <span key={a.bill.id} className="block">
                          <Link href={`/finance/ap/bills/${a.bill.id}`} className="font-mono hover:underline">
                            {a.bill.number}
                          </Link>{" "}
                          {formatIDR(toRupiah(a.amount))}
                        </span>
                      ))}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{formatIDR(toRupiah(p.amount))}</TableCell>
                    <TableCell>
                      {canWrite && p.status === "POSTED" ? <VoidDocumentButton kind="billPayment" id={p.id} label={p.number} today={ctx.today} /> : null}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </Card>
        {canWrite ? (
          <Card className="h-fit">
            <CardHeader>
              <CardTitle>Pay a vendor</CardTitle>
            </CardHeader>
            <CardContent>
              <BillPaymentForm
                branches={writeBranches}
                vendors={vendors.map((v) => ({ id: v.id, name: v.name }))}
                openBills={openBills}
                cashAccounts={cashAccounts}
                today={ctx.today}
              />
            </CardContent>
          </Card>
        ) : null}
      </div>
    </>
  );
}
