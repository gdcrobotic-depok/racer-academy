import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { z } from "zod";
import { requirePagePermission } from "@/lib/auth/guards";
import { hasPermission } from "@/lib/auth/permissions";
import { withRLS } from "@/lib/db/with-rls";
import { JOURNAL_SOURCE_LABEL, REVERSIBLE_SOURCES } from "@/lib/constants/finance";
import { getJournal } from "@/lib/services/accounting/journal.service";
import { dateKeyInZone, dateKeyOfDateColumn, DEFAULT_TIMEZONE } from "@/lib/utils/dates";
import { formatIDR, toRupiah } from "@/lib/utils/money";
import { ReverseJournalForm } from "@/components/finance/reverse-journal-form";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export const metadata = { title: "Journal entry" };

export default async function JournalEntryPage({ params }: { params: Promise<{ entryId: string }> }) {
  const user = await requirePagePermission("finance:read");
  const { entryId } = await params;
  if (!z.uuid().safeParse(entryId).success) notFound();

  const entry = await withRLS(user, (tx) => getJournal(tx, entryId));
  if (!entry) notFound();

  const debit = entry.lines.reduce((s, l) => s + toRupiah(l.debit), 0);
  const credit = entry.lines.reduce((s, l) => s + toRupiah(l.credit), 0);
  const canReverse =
    entry.status === "POSTED" &&
    (REVERSIBLE_SOURCES as readonly string[]).includes(entry.sourceType) &&
    hasPermission(user.roles, "finance:write", entry.branchId);

  return (
    <>
      <Link href="/finance/journals" className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Journals
      </Link>
      <div className="mb-6">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="font-mono text-xl font-bold">{entry.number}</h1>
          <Badge variant={entry.status === "POSTED" ? "success" : "outline"}>{entry.status === "POSTED" ? "Posted" : "Reversed"}</Badge>
          <Badge variant="secondary">{JOURNAL_SOURCE_LABEL[entry.sourceType]}</Badge>
        </div>
        <p className="mt-1 text-sm text-muted-foreground">
          {dateKeyOfDateColumn(entry.entryDate)} · {entry.branch.name} · period {entry.fiscalPeriod.year}-
          {String(entry.fiscalPeriod.month).padStart(2, "0")} · {entry.createdBy?.fullName ?? "System"}
        </p>
        <p className="mt-2">{entry.description}</p>
        <div className="mt-2 flex flex-wrap gap-3 text-sm">
          {entry.invoice ? (
            <Link href={`/billing/invoices/${entry.invoice.id}`} className="text-primary hover:underline">
              Invoice {entry.invoice.number}
            </Link>
          ) : null}
          {entry.payment ? <span className="text-muted-foreground">Payment {entry.payment.orderId}</span> : null}
          {entry.expense ? <span className="text-muted-foreground">Expense: {entry.expense.description}</span> : null}
          {entry.reversalOf ? (
            <Link href={`/finance/journals/${entry.reversalOf.id}`} className="text-primary hover:underline">
              Reverses {entry.reversalOf.number}
            </Link>
          ) : null}
          {entry.reversedBy ? (
            <Link href={`/finance/journals/${entry.reversedBy.id}`} className="text-primary hover:underline">
              Reversed by {entry.reversedBy.number}
            </Link>
          ) : null}
        </div>
      </div>

      <Card className="max-w-4xl py-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Account</TableHead>
              <TableHead>Memo</TableHead>
              <TableHead className="text-right">Debit</TableHead>
              <TableHead className="text-right">Credit</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {entry.lines.map((l) => (
              <TableRow key={l.id}>
                <TableCell>
                  <Link href={`/finance/ledger?account=${l.account.id}`} className="hover:underline">
                    <span className="mr-2 font-mono text-xs text-muted-foreground">{l.account.code}</span>
                    {l.account.name}
                  </Link>
                </TableCell>
                <TableCell className="text-muted-foreground">{l.memo}</TableCell>
                <TableCell className="text-right tabular-nums">{toRupiah(l.debit) ? formatIDR(toRupiah(l.debit)) : ""}</TableCell>
                <TableCell className="text-right tabular-nums">{toRupiah(l.credit) ? formatIDR(toRupiah(l.credit)) : ""}</TableCell>
              </TableRow>
            ))}
            <TableRow className="font-semibold">
              <TableCell colSpan={2}>Total</TableCell>
              <TableCell className="text-right tabular-nums">{formatIDR(debit)}</TableCell>
              <TableCell className="text-right tabular-nums">{formatIDR(credit)}</TableCell>
            </TableRow>
          </TableBody>
        </Table>
      </Card>

      {canReverse ? (
        <Card className="mt-6 max-w-xl">
          <CardContent>
            <ReverseJournalForm entryId={entry.id} today={dateKeyInZone(new Date(), DEFAULT_TIMEZONE)} />
          </CardContent>
        </Card>
      ) : entry.status === "POSTED" && !(REVERSIBLE_SOURCES as readonly string[]).includes(entry.sourceType) ? (
        <p className="mt-6 max-w-xl text-sm text-muted-foreground">
          This entry belongs to a billing or expense document. Correct it through the document (void the invoice, refund the
          payment or void the expense); the ledger reverses it automatically.
        </p>
      ) : null}
    </>
  );
}
