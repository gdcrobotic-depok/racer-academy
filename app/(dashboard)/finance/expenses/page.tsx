import Link from "next/link";
import { requirePagePermission } from "@/lib/auth/guards";
import { hasPermission } from "@/lib/auth/permissions";
import { withRLS } from "@/lib/db/with-rls";
import { EXPENSE_STATUS_LABEL } from "@/lib/constants/finance";
import { listExpenses } from "@/lib/services/accounting/expense.service";
import { financeBranches, reportContext } from "@/lib/services/accounting/finance-page";
import { loadAccounts } from "@/lib/services/accounting/reports.service";
import { dateKeyOfDateColumn } from "@/lib/utils/dates";
import { formatIDR, toRupiah } from "@/lib/utils/money";
import { ExpenseActions } from "@/components/finance/expense-actions";
import { ExpenseForm } from "@/components/finance/expense-form";
import { ReportFilters } from "@/components/finance/report-filters";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export const metadata = { title: "Expenses" };

export default async function ExpensesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requirePagePermission("finance:read");
  const ctx = reportContext(user, await searchParams);
  const canWrite = hasPermission(user.roles, "finance:write");

  const [expenses, accounts, branches] = await withRLS(user, (tx) =>
    Promise.all([listExpenses(tx, { branchIds: ctx.branchIds, from: ctx.from, to: ctx.to }), loadAccounts(tx), financeBranches(tx, user)]),
  );

  const categories = accounts.filter((a) => a.type === "EXPENSE" && a.isPostable && a.isActive).map((a) => ({ id: a.id, label: `${a.code} · ${a.name}` }));
  const cashAccounts = accounts
    .filter((a) => a.cashFlowCategory === "CASH_EQUIVALENT" && a.isPostable && a.systemKey !== "GATEWAY_CLEARING")
    .map((a) => ({ id: a.id, label: `${a.code} · ${a.name}` }));
  const total = expenses.filter((e) => e.status !== "VOID").reduce((s, e) => s + toRupiah(e.amount) + toRupiah(e.taxAmount), 0);

  return (
    <>
      <PageHeader title="Expenses" description={`${expenses.length} expense(s) · ${formatIDR(total)} in this range`} />
      <ReportFilters branches={branches} branch={ctx.branch} from={ctx.from} to={ctx.to} />
      <div className="grid gap-6 xl:grid-cols-[1fr_24rem]">
        <Card className="py-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead>Expense</TableHead>
                <TableHead>Account</TableHead>
                <TableHead className="text-right">Amount</TableHead>
                <TableHead>Status</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {expenses.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="h-24 text-center text-muted-foreground">
                    No expenses in this range.
                  </TableCell>
                </TableRow>
              ) : (
                expenses.map((e) => (
                  <TableRow key={e.id} className={e.status === "VOID" ? "opacity-60" : ""}>
                    <TableCell>
                      {dateKeyOfDateColumn(e.expenseDate)}
                      <span className="block text-xs text-muted-foreground">{e.branch.code}</span>
                    </TableCell>
                    <TableCell className="max-w-72 whitespace-normal">
                      {e.vendorName ? <span className="font-medium">{e.vendorName} · </span> : null}
                      {e.description}
                      {e.journalEntries.length ? (
                        <span className="block text-xs">
                          {e.journalEntries.map((j) => (
                            <Link key={j.id} href={`/finance/journals/${j.id}`} className="mr-2 font-mono text-muted-foreground hover:underline">
                              {j.number}
                            </Link>
                          ))}
                        </span>
                      ) : null}
                    </TableCell>
                    <TableCell className="whitespace-normal text-sm">
                      {e.categoryAccount.code} {e.categoryAccount.name}
                      {e.paymentAccount ? <span className="block text-xs text-muted-foreground">paid from {e.paymentAccount.name}</span> : null}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatIDR(toRupiah(e.amount) + toRupiah(e.taxAmount))}
                      {toRupiah(e.taxAmount) ? <span className="block text-xs text-muted-foreground">incl. tax {formatIDR(toRupiah(e.taxAmount))}</span> : null}
                    </TableCell>
                    <TableCell>
                      <Badge variant={e.status === "PAID" ? "success" : e.status === "APPROVED" ? "warning" : "outline"}>
                        {EXPENSE_STATUS_LABEL[e.status]}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      {canWrite ? <ExpenseActions expenseId={e.id} status={e.status} cashAccounts={cashAccounts} today={ctx.today} /> : null}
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
              <CardTitle>Record expense</CardTitle>
            </CardHeader>
            <CardContent>
              <ExpenseForm branches={branches} categories={categories} cashAccounts={cashAccounts} today={ctx.today} />
            </CardContent>
          </Card>
        ) : null}
      </div>
    </>
  );
}
