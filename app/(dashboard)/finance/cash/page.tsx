import Link from "next/link";
import { requirePagePermission } from "@/lib/auth/guards";
import { branchScope } from "@/lib/auth/permissions";
import { withRLS } from "@/lib/db/with-rls";
import { CASH_ACCOUNT_KIND_LABEL } from "@/lib/constants/finance";
import { cashPosition } from "@/lib/services/accounting/cash.service";
import { financeBranches, reportContext } from "@/lib/services/accounting/finance-page";
import { formatIDR } from "@/lib/utils/money";
import { CashAccountForm, CashAccountToggle } from "@/components/finance/ops/cash-forms";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export const metadata = { title: "Cash & bank" };

export default async function CashPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requirePagePermission("finance:read");
  const ctx = reportContext(user, await searchParams);
  const globalWriter = branchScope(user.roles, "finance:write").all;
  const [accounts, branches] = await withRLS(user, async (tx) => [await cashPosition(tx, { branchIds: ctx.branchIds, asOf: ctx.today }), await financeBranches(tx, user)] as const);
  const total = accounts.filter((a) => a.kind !== "GATEWAY").reduce((s, a) => s + a.balance, 0);
  const gateway = accounts.filter((a) => a.kind === "GATEWAY").reduce((s, a) => s + a.balance, 0);

  return (
    <>
      <PageHeader
        title="Cash & bank"
        description={`Balances per account from the general ledger, as of ${ctx.today}. Cash & bank ${formatIDR(total)}${gateway ? ` · gateway clearing ${formatIDR(gateway)}` : ""}.`}
      />
      <div className="mb-4 flex flex-wrap gap-2 text-sm">
        <Link href="/finance/cash/transfers" className="text-primary hover:underline">
          Transfers & petty cash →
        </Link>
        <Link href="/finance/cash/reconciliation" className="text-primary hover:underline">
          Bank reconciliation →
        </Link>
      </div>
      <div className="grid gap-6 xl:grid-cols-[1fr_24rem]">
        <Card className="py-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Account</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Per branch</TableHead>
                <TableHead className="text-right">Balance</TableHead>
                {globalWriter ? <TableHead /> : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {accounts.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} className="h-24 text-center text-muted-foreground">
                    No cash or bank accounts registered.
                  </TableCell>
                </TableRow>
              ) : (
                accounts.map((a) => (
                  <TableRow key={a.id} className={a.isActive ? "" : "opacity-60"}>
                    <TableCell className="whitespace-normal">
                      <Link href={`/finance/ledger?account=${a.account.id}`} className="hover:underline">
                        <span className="font-mono text-xs">{a.account.code}</span> {a.account.name}
                      </Link>
                      <span className="block text-xs text-muted-foreground">
                        {[a.bankName, a.accountNumber, a.accountHolder].filter(Boolean).join(" · ")}
                        {a.branch ? ` · ${a.branch.code} only` : ""}
                      </span>
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline">{CASH_ACCOUNT_KIND_LABEL[a.kind]}</Badge>
                      {a.isActive ? null : <span className="ml-1 text-xs text-muted-foreground">inactive</span>}
                    </TableCell>
                    <TableCell className="text-xs tabular-nums">
                      {a.perBranch.map((b) => (
                        <span key={b.branchId} className="block">
                          {b.branchCode} {formatIDR(b.balance)}
                        </span>
                      ))}
                    </TableCell>
                    <TableCell className={`text-right font-medium tabular-nums ${a.balance < 0 ? "text-destructive" : ""}`}>{formatIDR(a.balance)}</TableCell>
                    {globalWriter ? <TableCell>{a.kind === "GATEWAY" ? null : <CashAccountToggle cashAccountId={a.id} active={a.isActive} />}</TableCell> : null}
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </Card>
        {globalWriter ? (
          <Card className="h-fit">
            <CardHeader>
              <CardTitle>Add cash / bank account</CardTitle>
            </CardHeader>
            <CardContent>
              <CashAccountForm branches={branches.map((b) => ({ id: b.id, label: b.name }))} />
            </CardContent>
          </Card>
        ) : null}
      </div>
    </>
  );
}
