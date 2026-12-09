import Link from "next/link";
import { z } from "zod";
import { requirePagePermission } from "@/lib/auth/guards";
import { withRLS } from "@/lib/db/with-rls";
import { JOURNAL_SOURCE_LABEL } from "@/lib/constants/finance";
import { financeBranches, reportContext } from "@/lib/services/accounting/finance-page";
import { generalLedger, loadAccounts } from "@/lib/services/accounting/reports.service";
import { dateKeyOfDateColumn } from "@/lib/utils/dates";
import { formatIDR } from "@/lib/utils/money";
import { ReportFilters } from "@/components/finance/report-filters";
import { Amount } from "@/components/finance/statement";
import { PageHeader } from "@/components/layout/page-header";
import { Card } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export const metadata = { title: "General ledger" };

export default async function LedgerPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requirePagePermission("finance:read");
  const raw = await searchParams;
  const ctx = reportContext(user, raw);
  const accountId = z.uuid().safeParse(raw.account).data;

  const { accounts, branches, ledger } = await withRLS(user, async (tx) => {
    const [accounts, branches, ledger] = await Promise.all([
      loadAccounts(tx),
      financeBranches(tx, user),
      accountId ? generalLedger(tx, { accountId, branchIds: ctx.branchIds, from: ctx.from, to: ctx.to }) : Promise.resolve(null),
    ]);
    return { accounts, branches, ledger };
  });

  return (
    <>
      <PageHeader title="General ledger" description="Every posted line for one account, with running balance." />
      <ReportFilters
        branches={branches}
        branch={ctx.branch}
        from={ctx.from}
        to={ctx.to}
        extra={
          <div className="grid gap-1.5">
            <Label htmlFor="account">Account</Label>
            <div className="w-72">
              <NativeSelect id="account" name="account" defaultValue={accountId ?? ""}>
                <option value="">Choose an account…</option>
                {accounts
                  .filter((a) => a.isPostable)
                  .map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.code} · {a.name}
                    </option>
                  ))}
              </NativeSelect>
            </div>
          </div>
        }
      />

      {!ledger ? (
        <p className="text-sm text-muted-foreground">Pick an account to see its ledger.</p>
      ) : (
        <Card className="py-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead>Entry</TableHead>
                <TableHead>Description</TableHead>
                <TableHead className="text-right">Debit</TableHead>
                <TableHead className="text-right">Credit</TableHead>
                <TableHead className="text-right">Balance</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              <TableRow className="bg-muted/40">
                <TableCell colSpan={5} className="font-medium">
                  Opening balance · {ledger.account.code} {ledger.account.name}
                </TableCell>
                <TableCell className="text-right">
                  <Amount value={ledger.openingBalance} />
                </TableCell>
              </TableRow>
              {ledger.rows.map((r) => (
                <TableRow key={r.id}>
                  <TableCell>{dateKeyOfDateColumn(r.journalEntry.entryDate)}</TableCell>
                  <TableCell>
                    <Link href={`/finance/journals/${r.journalEntry.id}`} className="font-mono text-xs hover:underline">
                      {r.journalEntry.number}
                    </Link>
                    <span className="block text-xs text-muted-foreground">{JOURNAL_SOURCE_LABEL[r.journalEntry.sourceType]}</span>
                  </TableCell>
                  <TableCell className="max-w-80 whitespace-normal">
                    {r.journalEntry.description}
                    {r.memo ? <span className="block text-xs text-muted-foreground">{r.memo}</span> : null}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{r.debit ? formatIDR(r.debit) : ""}</TableCell>
                  <TableCell className="text-right tabular-nums">{r.credit ? formatIDR(r.credit) : ""}</TableCell>
                  <TableCell className="text-right">
                    <Amount value={r.balance} />
                  </TableCell>
                </TableRow>
              ))}
              <TableRow className="bg-muted/40 font-semibold">
                <TableCell colSpan={5}>Closing balance{ledger.truncated ? " (first 2,000 lines shown — narrow the range)" : ""}</TableCell>
                <TableCell className="text-right">
                  <Amount value={ledger.closingBalance} strong />
                </TableCell>
              </TableRow>
            </TableBody>
          </Table>
        </Card>
      )}
    </>
  );
}
