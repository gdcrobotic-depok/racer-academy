import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { z } from "zod";
import { requirePagePermission } from "@/lib/auth/guards";
import { hasPermission } from "@/lib/auth/permissions";
import { withRLS } from "@/lib/db/with-rls";
import { counterAccountOptions } from "@/lib/services/accounting/ap-page";
import { reconciliationView } from "@/lib/services/accounting/reconciliation.service";
import { AppError } from "@/lib/utils/errors";
import { formatIDR } from "@/lib/utils/money";
import { StatementLineRow, StatementToolbar } from "@/components/finance/ops/reconciliation-workbench";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export const metadata = { title: "Reconcile statement" };

export default async function StatementPage({ params }: { params: Promise<{ statementId: string }> }) {
  const user = await requirePagePermission("finance:read");
  const statementId = z.uuid().safeParse((await params).statementId).data;
  if (!statementId) notFound();
  const result = await withRLS(user, async (tx) => {
    try {
      return [await reconciliationView(tx, statementId), await counterAccountOptions(tx)] as const;
    } catch (e) {
      if (e instanceof AppError && e.code === "NOT_FOUND") return null;
      throw e;
    }
  });
  if (!result) notFound();
  const [view, counterAccounts] = result;
  const canWrite = hasPermission(user.roles, "finance:write", view.branchId);
  const reconciled = view.status === "RECONCILED";
  const locked = reconciled || !canWrite;
  const matched = view.lines.filter((l) => l.matched).length;
  const s = view.summary;

  return (
    <>
      <Link href="/finance/cash/reconciliation" className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Statements
      </Link>
      <PageHeader
        title={`${view.account.account.code} · ${view.account.account.name}`}
        description={`${view.branch.name} · ${view.periodStart} – ${view.periodEnd}${view.account.accountNumber ? ` · ${view.account.bankName ?? ""} ${view.account.accountNumber}` : ""}`}
        actions={canWrite ? <StatementToolbar statementId={view.id} reconciled={reconciled} balanced={s.balanced} /> : null}
      />
      <div className="mb-6 grid gap-4 md:grid-cols-4">
        <Card className="gap-1 py-4">
          <CardContent className="grid gap-0.5 text-sm">
            <span className="text-muted-foreground">Statement</span>
            <span className="tabular-nums">Opening {formatIDR(view.opening)}</span>
            <span className="font-semibold tabular-nums">Closing {formatIDR(view.closing)}</span>
            {view.statementCheck !== 0 ? <span className="text-xs text-destructive">Lines don&apos;t add up: off by {formatIDR(view.statementCheck)}</span> : null}
          </CardContent>
        </Card>
        <Card className="gap-1 py-4">
          <CardContent className="grid gap-0.5 text-sm">
            <span className="text-muted-foreground">Ledger balance at {view.periodEnd}</span>
            <span className="font-semibold tabular-nums">{formatIDR(view.glBalanceAtEnd)}</span>
            <span className="text-xs text-muted-foreground">
              {view.inPeriodUnmatched.length} unmatched ledger item(s) in period
            </span>
          </CardContent>
        </Card>
        <Card className="gap-1 py-4">
          <CardContent className="grid gap-0.5 text-sm">
            <span className="text-muted-foreground">Matched</span>
            <span className="font-semibold tabular-nums">
              {matched} / {view.lines.length}
            </span>
          </CardContent>
        </Card>
        <Card className="gap-1 py-4">
          <CardContent className="grid gap-0.5 text-sm">
            <span className="text-muted-foreground">Difference</span>
            <span className={`font-semibold tabular-nums ${s.difference === 0 ? "" : "text-destructive"}`}>{formatIDR(s.difference)}</span>
            {reconciled ? <Badge variant="success">Reconciled</Badge> : s.balanced ? <Badge variant="info">Ready to reconcile</Badge> : <Badge variant="warning">Open</Badge>}
          </CardContent>
        </Card>
      </div>

      <Card className="mb-6 py-0">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
              <tr>
                <th className="px-3 py-2">Date</th>
                <th className="px-3 py-2">Bank description</th>
                <th className="px-3 py-2 text-right">Amount</th>
                <th className="w-[45%] px-3 py-2">Ledger match</th>
              </tr>
            </thead>
            <tbody>
              {view.lines.map((l) => (
                <StatementLineRow key={l.id} line={l} ledger={view.ledger} counterAccounts={counterAccounts} locked={locked} />
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {view.inPeriodUnmatched.length > 0 ? (
        <Card className="gap-2">
          <CardHeader>
            <CardTitle>In the ledger but not on the statement</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-1 text-sm">
            <p className="text-xs text-muted-foreground">Usually timing (deposits in transit, uncleared payments) or entries booked to the wrong account.</p>
            {view.inPeriodUnmatched.map((g) => (
              <Link key={g.id} href={`/finance/journals/${g.entryId}`} className="flex justify-between gap-3 hover:underline">
                <span>
                  {g.date} · <span className="font-mono text-xs">{g.number}</span> · {g.description}
                </span>
                <span className={`tabular-nums ${g.amount < 0 ? "text-destructive" : ""}`}>{formatIDR(g.amount)}</span>
              </Link>
            ))}
          </CardContent>
        </Card>
      ) : null}
    </>
  );
}
