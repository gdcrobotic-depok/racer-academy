import Link from "next/link";
import { requirePagePermission } from "@/lib/auth/guards";
import { branchScope, hasPermission } from "@/lib/auth/permissions";
import { withRLS } from "@/lib/db/with-rls";
import { financeBranches, reportContext } from "@/lib/services/accounting/finance-page";
import { listBankStatements } from "@/lib/services/accounting/reconciliation.service";
import { dateKeyOfDateColumn } from "@/lib/utils/dates";
import { formatIDR, toRupiah } from "@/lib/utils/money";
import { StatementImport } from "@/components/finance/ops/statement-import";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export const metadata = { title: "Bank reconciliation" };

export default async function ReconciliationPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requirePagePermission("finance:read");
  const ctx = reportContext(user, await searchParams);
  const canWrite = hasPermission(user.roles, "finance:write");
  const writeScope = branchScope(user.roles, "finance:write");
  const [statements, cashAccounts, branches] = await withRLS(user, async (tx) => [
    await listBankStatements(tx, { branchIds: ctx.branchIds }),
    await tx.cashAccount.findMany({
      where: { isActive: true, account: { isActive: true } },
      orderBy: { account: { code: "asc" } },
      select: { id: true, branchId: true, branch: { select: { code: true } }, account: { select: { code: true, name: true } } },
    }),
    await financeBranches(tx, user),
  ] as const);
  const writeBranches = branches.filter((b) => writeScope.all || writeScope.branchIds.includes(b.id)).map((b) => ({ id: b.id, label: b.name }));
  const importable = cashAccounts
    .filter((a) => !a.branchId || writeScope.all || writeScope.branchIds.includes(a.branchId))
    .map((a) => ({ id: a.id, branchId: a.branchId, label: `${a.account.code} · ${a.account.name}${a.branch ? ` (${a.branch.code})` : ""}` }));

  return (
    <>
      <PageHeader title="Bank reconciliation" description="Import a bank statement, match each line to the ledger, book fees and interest, then mark the period reconciled." />
      <div className="grid gap-6 xl:grid-cols-[1fr_30rem]">
        <Card className="h-fit py-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Account</TableHead>
                <TableHead>Period</TableHead>
                <TableHead className="text-right">Closing</TableHead>
                <TableHead>Progress</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {statements.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={4} className="h-24 text-center text-muted-foreground">
                    No statements imported yet.
                  </TableCell>
                </TableRow>
              ) : (
                statements.map((s) => (
                  <TableRow key={s.id}>
                    <TableCell className="whitespace-normal">
                      <Link href={`/finance/cash/reconciliation/${s.id}`} className="hover:underline">
                        <span className="font-mono text-xs">{s.cashAccount.account.code}</span> {s.cashAccount.account.name}
                      </Link>
                      <span className="block text-xs text-muted-foreground">{s.branch.code}</span>
                    </TableCell>
                    <TableCell>
                      {dateKeyOfDateColumn(s.periodStart)} – {dateKeyOfDateColumn(s.periodEnd)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{formatIDR(toRupiah(s.closingBalance))}</TableCell>
                    <TableCell>
                      {s.status === "RECONCILED" ? (
                        <Badge variant="success">Reconciled</Badge>
                      ) : (
                        <Badge variant={s.unmatched ? "warning" : "info"}>
                          {s._count.lines - s.unmatched}/{s._count.lines} matched
                        </Badge>
                      )}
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
              <CardTitle>Import a statement</CardTitle>
            </CardHeader>
            <CardContent>
              {importable.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  Register a bank account first under{" "}
                  <Link href="/finance/cash" className="text-primary hover:underline">
                    Cash & bank
                  </Link>
                  .
                </p>
              ) : (
                <StatementImport accounts={importable} branches={writeBranches} today={ctx.today} />
              )}
            </CardContent>
          </Card>
        ) : null}
      </div>
    </>
  );
}
