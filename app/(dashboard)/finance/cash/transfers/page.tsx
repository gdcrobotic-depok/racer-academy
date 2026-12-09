import Link from "next/link";
import { requirePagePermission } from "@/lib/auth/guards";
import { branchScope, hasPermission } from "@/lib/auth/permissions";
import { withRLS } from "@/lib/db/with-rls";
import { cashAccountOptions, listCashTransfers } from "@/lib/services/accounting/cash.service";
import { financeBranches, reportContext } from "@/lib/services/accounting/finance-page";
import { dateKeyOfDateColumn } from "@/lib/utils/dates";
import { formatIDR, toRupiah } from "@/lib/utils/money";
import { CashTransferForm } from "@/components/finance/ops/cash-forms";
import { VoidDocumentButton } from "@/components/finance/ops/void-document-button";
import { ReportFilters } from "@/components/finance/report-filters";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export const metadata = { title: "Cash transfers" };

export default async function CashTransfersPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requirePagePermission("finance:read");
  const ctx = reportContext(user, await searchParams);
  const canWrite = hasPermission(user.roles, "finance:write");
  const writeScope = branchScope(user.roles, "finance:write");
  const [transfers, accounts, branches] = await withRLS(user, async (tx) => [
    await listCashTransfers(tx, { branchIds: ctx.branchIds, from: ctx.from, to: ctx.to }),
    await cashAccountOptions(tx, { includeGateway: true }),
    await financeBranches(tx, user),
  ] as const);
  const writeBranches = branches.filter((b) => writeScope.all || writeScope.branchIds.includes(b.id)).map((b) => ({ id: b.id, label: b.name }));

  return (
    <>
      <PageHeader
        title="Transfers & petty cash"
        description="Move money between bank, cash and petty cash accounts, e.g. topping up petty cash or settling gateway payouts to the bank."
      />
      <ReportFilters branches={branches} branch={ctx.branch} from={ctx.from} to={ctx.to} />
      <div className="grid gap-6 xl:grid-cols-[1fr_26rem]">
        <Card className="py-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead>From → To</TableHead>
                <TableHead className="text-right">Amount</TableHead>
                <TableHead className="text-right">Fee</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {transfers.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} className="h-24 text-center text-muted-foreground">
                    No transfers in this range.
                  </TableCell>
                </TableRow>
              ) : (
                transfers.map((t) => (
                  <TableRow key={t.id} className={t.status === "VOID" ? "opacity-60" : ""}>
                    <TableCell>
                      {dateKeyOfDateColumn(t.transferDate)}
                      <span className="block font-mono text-xs text-muted-foreground">
                        {t.number} · {t.branch.code}
                      </span>
                    </TableCell>
                    <TableCell className="whitespace-normal">
                      {t.fromAccount.name} → {t.toAccount.name}
                      <span className="block text-xs text-muted-foreground">
                        {[t.reference, t.notes].filter(Boolean).join(" · ")}
                        {t.journalEntries.map((j) => (
                          <Link key={j.id} href={`/finance/journals/${j.id}`} className="ml-1 font-mono hover:underline">
                            {j.number}
                          </Link>
                        ))}
                      </span>
                      {t.status === "VOID" ? <Badge variant="outline">Void: {t.voidReason}</Badge> : null}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{formatIDR(toRupiah(t.amount))}</TableCell>
                    <TableCell className="text-right tabular-nums">{toRupiah(t.feeAmount) ? formatIDR(toRupiah(t.feeAmount)) : "—"}</TableCell>
                    <TableCell>{canWrite && t.status === "POSTED" ? <VoidDocumentButton kind="cashTransfer" id={t.id} label={t.number} today={ctx.today} /> : null}</TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </Card>
        {canWrite ? (
          <Card className="h-fit">
            <CardHeader>
              <CardTitle>New transfer</CardTitle>
            </CardHeader>
            <CardContent>
              <CashTransferForm branches={writeBranches} accounts={accounts} today={ctx.today} />
            </CardContent>
          </Card>
        ) : null}
      </div>
    </>
  );
}
