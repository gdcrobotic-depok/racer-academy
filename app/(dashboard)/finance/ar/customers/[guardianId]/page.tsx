import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { z } from "zod";
import { requirePagePermission } from "@/lib/auth/guards";
import { hasPermission } from "@/lib/auth/permissions";
import { withRLS } from "@/lib/db/with-rls";
import { customerCard } from "@/lib/services/accounting/ar.service";
import { financeBranchIds } from "@/lib/auth/finance-scope";
import { cashAccountOptions } from "@/lib/services/accounting/cash.service";
import { dateKeyInZone, DEFAULT_TIMEZONE, dateKeyOfDateColumn } from "@/lib/utils/dates";
import { formatIDR, toRupiah } from "@/lib/utils/money";
import { ArAdjustmentForm } from "@/components/finance/ops/ar-adjustment-form";
import { Amount } from "@/components/finance/statement";
import { PageHeader } from "@/components/layout/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export const metadata = { title: "Customer card" };

export default async function CustomerCardPage({ params }: { params: Promise<{ guardianId: string }> }) {
  const user = await requirePagePermission("finance:read");
  const guardianId = z.uuid().safeParse((await params).guardianId).data;
  if (!guardianId) notFound();
  const today = dateKeyInZone(new Date(), DEFAULT_TIMEZONE);

  const [card, cashAccounts] = await withRLS(user, async (tx) => [
    await customerCard(tx, { guardianId, branchIds: financeBranchIds(user) }),
    await cashAccountOptions(tx),
  ] as const);
  if (!card) notFound();
  const canWrite = hasPermission(user.roles, "finance:write");

  return (
    <>
      <Link href="/finance/ar/customers" className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Customer cards
      </Link>
      <PageHeader
        title={card.guardian.fullName}
        description={`${card.guardian.branch.name} · ${card.guardian.phone}${card.guardian.email ? ` · ${card.guardian.email}` : ""} · children: ${
          card.guardian.students.map((s) => s.student.fullName).join(", ") || "—"
        }`}
      />
      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        <Card className="gap-1 px-4 py-3">
          <p className="text-xs text-muted-foreground">Balance owed</p>
          <p className="text-xl font-semibold tabular-nums">{formatIDR(card.balance)}</p>
        </Card>
        <Card className="gap-1 px-4 py-3">
          <p className="text-xs text-muted-foreground">Open invoices</p>
          <p className="text-xl font-semibold tabular-nums">{card.openInvoices.length}</p>
        </Card>
        <Card className={`gap-1 px-4 py-3 ${card.credit > 0 ? "border-warning/50" : ""}`}>
          <p className="text-xs text-muted-foreground">Unused credit (overpaid)</p>
          <p className="text-xl font-semibold tabular-nums">{formatIDR(card.credit)}</p>
        </Card>
      </div>

      <div className="grid gap-6 xl:grid-cols-[1fr_24rem]">
        <Card className="py-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead>Document</TableHead>
                <TableHead className="text-right">Charge</TableHead>
                <TableHead className="text-right">Paid / credited</TableHead>
                <TableHead className="text-right">Balance</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {card.entries.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} className="h-24 text-center text-muted-foreground">
                    No invoices yet.
                  </TableCell>
                </TableRow>
              ) : (
                card.entries.map((e, i) => (
                  <TableRow key={i}>
                    <TableCell className="tabular-nums">{e.date}</TableCell>
                    <TableCell className="whitespace-normal">
                      <span className="font-medium">{e.kind}</span>{" "}
                      {e.href ? (
                        <Link href={e.href} className="font-mono text-xs hover:underline">
                          {e.ref}
                        </Link>
                      ) : (
                        <span className="font-mono text-xs">{e.ref}</span>
                      )}
                      {e.detail ? <span className="block text-xs text-muted-foreground">{e.detail}</span> : null}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{e.charge ? formatIDR(e.charge) : ""}</TableCell>
                    <TableCell className="text-right tabular-nums">{e.credit ? formatIDR(e.credit) : ""}</TableCell>
                    <TableCell className="text-right">
                      <Amount value={e.balance} />
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </Card>

        <div className="grid h-fit gap-4">
          {card.openInvoices.length ? (
            <Card className="gap-2">
              <CardHeader>
                <CardTitle>Open invoices</CardTitle>
              </CardHeader>
              <CardContent className="grid gap-1 text-sm">
                {card.openInvoices.map((i) => (
                  <p key={i.id} className="flex justify-between gap-2">
                    <Link href={`/billing/invoices/${i.id}`} className="font-mono hover:underline">
                      {i.number}
                    </Link>
                    <span className="text-muted-foreground">due {dateKeyOfDateColumn(i.dueDate)}</span>
                    <span className="tabular-nums">{formatIDR(i.outstanding)}</span>
                  </p>
                ))}
              </CardContent>
            </Card>
          ) : null}
          {card.creditRefunds.length ? (
            <Card className="gap-2">
              <CardHeader>
                <CardTitle>Credit refunded</CardTitle>
              </CardHeader>
              <CardContent className="grid gap-1 text-sm">
                {card.creditRefunds.map((r) => (
                  <p key={r.id} className="flex justify-between gap-2">
                    <span className="font-mono">{r.number}</span>
                    <span>{dateKeyOfDateColumn(r.adjustmentDate)}</span>
                    <span className="tabular-nums">{formatIDR(toRupiah(r.amount))}</span>
                  </p>
                ))}
              </CardContent>
            </Card>
          ) : null}
          {canWrite && (card.openInvoices.length || card.credit > 0) ? (
            <Card>
              <CardHeader>
                <CardTitle>Adjust</CardTitle>
              </CardHeader>
              <CardContent>
                <ArAdjustmentForm
                  today={today}
                  invoices={card.openInvoices.map((i) => ({
                    id: i.id,
                    label: `${i.number} · ${formatIDR(i.outstanding)}`,
                    outstanding: i.outstanding,
                    guardianId: card.guardian.id,
                  }))}
                  credit={card.credit > 0 ? { guardianId: card.guardian.id, amount: card.credit } : null}
                  cashAccounts={cashAccounts}
                />
              </CardContent>
            </Card>
          ) : null}
        </div>
      </div>
    </>
  );
}
