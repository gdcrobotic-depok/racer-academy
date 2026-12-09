import Link from "next/link";
import { Plus } from "lucide-react";
import { requirePagePermission } from "@/lib/auth/guards";
import { hasPermission } from "@/lib/auth/permissions";
import { withRLS } from "@/lib/db/with-rls";
import { JOURNAL_SOURCE_LABEL } from "@/lib/constants/finance";
import { financeBranches, reportContext } from "@/lib/services/accounting/finance-page";
import { listJournals } from "@/lib/services/accounting/journal.service";
import { dateKeyOfDateColumn } from "@/lib/utils/dates";
import { formatIDR, toRupiah } from "@/lib/utils/money";
import { ReportFilters } from "@/components/finance/report-filters";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export const metadata = { title: "Journals" };

export default async function JournalsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requirePagePermission("finance:read");
  const raw = await searchParams;
  const ctx = reportContext(user, raw);
  const source = typeof raw.source === "string" && raw.source in JOURNAL_SOURCE_LABEL ? raw.source : undefined;

  const [entries, branches] = await withRLS(user, (tx) =>
    Promise.all([listJournals(tx, { branchIds: ctx.branchIds, from: ctx.from, to: ctx.to, source }), financeBranches(tx, user)]),
  );

  return (
    <>
      <PageHeader
        title="Journal entries"
        description="System entries come from invoices, payments, refunds and expenses; adjustments are posted here."
        actions={
          hasPermission(user.roles, "finance:write") ? (
            <Button asChild size="sm">
              <Link href="/finance/journals/new">
                <Plus /> Manual entry
              </Link>
            </Button>
          ) : null
        }
      />
      <ReportFilters
        branches={branches}
        branch={ctx.branch}
        from={ctx.from}
        to={ctx.to}
        extra={
          <div className="grid gap-1.5">
            <Label htmlFor="source">Source</Label>
            <div className="w-48">
              <NativeSelect id="source" name="source" defaultValue={source ?? ""}>
                <option value="">All sources</option>
                {Object.entries(JOURNAL_SOURCE_LABEL).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </NativeSelect>
            </div>
          </div>
        }
      />
      <Card className="py-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Entry</TableHead>
              <TableHead>Date</TableHead>
              <TableHead>Description</TableHead>
              <TableHead>Source</TableHead>
              <TableHead className="text-right">Amount</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {entries.length === 0 ? (
              <TableRow>
                <TableCell colSpan={5} className="h-24 text-center text-muted-foreground">
                  No entries in this range.
                </TableCell>
              </TableRow>
            ) : (
              entries.map((e) => (
                <TableRow key={e.id} className={e.status === "REVERSED" ? "opacity-60" : ""}>
                  <TableCell>
                    <Link href={`/finance/journals/${e.id}`} className="font-mono text-xs hover:underline">
                      {e.number}
                    </Link>
                    {e.status === "REVERSED" ? (
                      <Badge variant="outline" className="ml-2">
                        Reversed
                      </Badge>
                    ) : null}
                  </TableCell>
                  <TableCell>{dateKeyOfDateColumn(e.entryDate)}</TableCell>
                  <TableCell className="max-w-96 whitespace-normal">{e.description}</TableCell>
                  <TableCell>
                    {JOURNAL_SOURCE_LABEL[e.sourceType]}
                    <span className="block text-xs text-muted-foreground">{e.branch.code}</span>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{formatIDR(e.lines.reduce((s, l) => s + toRupiah(l.debit), 0))}</TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </Card>
    </>
  );
}
