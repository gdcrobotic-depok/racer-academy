import Link from "next/link";
import { requirePagePermission } from "@/lib/auth/guards";
import { hasPermission } from "@/lib/auth/permissions";
import { withRLS } from "@/lib/db/with-rls";
import { AR_ADJUSTMENT_KIND_LABEL } from "@/lib/constants/finance";
import { listArAdjustments, openInvoices } from "@/lib/services/accounting/ar.service";
import { cashAccountOptions } from "@/lib/services/accounting/cash.service";
import { financeBranches, reportContext } from "@/lib/services/accounting/finance-page";
import { dateKeyOfDateColumn } from "@/lib/utils/dates";
import { formatIDR, toRupiah } from "@/lib/utils/money";
import { ArAdjustmentForm } from "@/components/finance/ops/ar-adjustment-form";
import { VoidDocumentButton } from "@/components/finance/ops/void-document-button";
import { ReportFilters } from "@/components/finance/report-filters";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export const metadata = { title: "Credit notes & write-offs" };

export default async function ArAdjustmentsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requirePagePermission("finance:read");
  const ctx = reportContext(user, await searchParams);
  const canWrite = hasPermission(user.roles, "finance:write");

  const [rows, invoices, cashAccounts, branches] = await withRLS(user, async (tx) => [
    await listArAdjustments(tx, { branchIds: ctx.branchIds, from: ctx.from, to: ctx.to }),
    canWrite ? await openInvoices(tx, { branchIds: ctx.branchIds }) : [],
    await cashAccountOptions(tx),
    await financeBranches(tx, user),
  ] as const);
  const total = (kind: string) => rows.filter((r) => r.kind === kind && r.status === "POSTED").reduce((s, r) => s + toRupiah(r.amount), 0);

  return (
    <>
      <PageHeader
        title="Credit notes & write-offs"
        description={`Credit notes ${formatIDR(total("CREDIT_NOTE"))} · write-offs ${formatIDR(total("WRITE_OFF"))} · credit applied ${formatIDR(total("CREDIT_APPLICATION"))} · refunded ${formatIDR(total("CREDIT_REFUND"))} in this range`}
      />
      <ReportFilters branches={branches} branch={ctx.branch} from={ctx.from} to={ctx.to} />
      <div className="grid gap-6 xl:grid-cols-[1fr_24rem]">
        <Card className="py-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead>Document</TableHead>
                <TableHead>Parent / invoice</TableHead>
                <TableHead className="text-right">Amount</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} className="h-24 text-center text-muted-foreground">
                    No adjustments in this range.
                  </TableCell>
                </TableRow>
              ) : (
                rows.map((r) => (
                  <TableRow key={r.id} className={r.status === "VOID" ? "opacity-60" : ""}>
                    <TableCell>
                      {dateKeyOfDateColumn(r.adjustmentDate)}
                      <span className="block text-xs text-muted-foreground">{r.branch.code}</span>
                    </TableCell>
                    <TableCell className="max-w-72 whitespace-normal">
                      <span className="font-mono text-xs">{r.number}</span> <Badge variant="outline">{AR_ADJUSTMENT_KIND_LABEL[r.kind]}</Badge>
                      {r.status === "VOID" ? (
                        <Badge variant="outline" className="ml-1">
                          Void
                        </Badge>
                      ) : null}
                      <span className="block text-xs text-muted-foreground">{r.voidReason ?? r.reason}</span>
                      {r.journalEntries.map((j) => (
                        <Link key={j.id} href={`/finance/journals/${j.id}`} className="mr-2 font-mono text-xs text-muted-foreground hover:underline">
                          {j.number}
                        </Link>
                      ))}
                    </TableCell>
                    <TableCell className="whitespace-normal">
                      <Link href={`/finance/ar/customers/${r.guardian.id}`} className="hover:underline">
                        {r.guardian.fullName}
                      </Link>
                      {r.invoice ? (
                        <Link href={`/billing/invoices/${r.invoice.id}`} className="block font-mono text-xs text-muted-foreground hover:underline">
                          {r.invoice.number}
                        </Link>
                      ) : r.cashAccount ? (
                        <span className="block text-xs text-muted-foreground">paid from {r.cashAccount.name}</span>
                      ) : null}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{formatIDR(toRupiah(r.amount))}</TableCell>
                    <TableCell>
                      {canWrite && r.status === "POSTED" ? <VoidDocumentButton kind="arAdjustment" id={r.id} label={r.number} today={ctx.today} /> : null}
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
              <CardTitle>New credit note / write-off</CardTitle>
            </CardHeader>
            <CardContent>
              <ArAdjustmentForm
                today={ctx.today}
                credit={null}
                onlyKinds={["CREDIT_NOTE", "WRITE_OFF"]}
                cashAccounts={cashAccounts}
                invoices={invoices.map((i) => ({
                  id: i.id,
                  label: `${i.number} · ${i.guardianName} · ${formatIDR(i.outstanding)}`,
                  outstanding: i.outstanding,
                  guardianId: i.guardianId,
                }))}
              />
              <p className="mt-3 text-xs text-muted-foreground">To apply or refund a parent&apos;s overpayment, use Customer credit.</p>
            </CardContent>
          </Card>
        ) : null}
      </div>
    </>
  );
}
