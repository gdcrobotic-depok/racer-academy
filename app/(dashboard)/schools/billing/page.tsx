import Link from "next/link";
import { Plus } from "lucide-react";
import { requirePagePermission } from "@/lib/auth/guards";
import { withRLS } from "@/lib/db/with-rls";
import { SCHOOL_INVOICE_STATUS_LABEL, SCHOOL_INVOICE_STATUS_TONE, SCHOOL_INVOICE_STATUSES } from "@/lib/constants/schools";
import { listSchoolInvoices, listSchoolPayments, schoolArAging } from "@/lib/services/schools/school-billing.service";
import { readableBranches, schoolCaps, schoolRange } from "@/lib/services/schools/school-page";
import { dateKeyOfDateColumn } from "@/lib/utils/dates";
import { formatIDR, toRupiah } from "@/lib/utils/money";
import { AgingTable } from "@/components/finance/ops/aging-table";
import { ReportFilters } from "@/components/finance/report-filters";
import { PageHeader } from "@/components/layout/page-header";
import { GenerateAllButton } from "@/components/schools/billing-forms";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export const metadata = { title: "School billing" };

export default async function SchoolBillingPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requirePagePermission("billing:read");
  const raw = await searchParams;
  const ctx = schoolRange(user, raw);
  const status = typeof raw.status === "string" && (raw.status === "UNPAID" || (SCHOOL_INVOICE_STATUSES as readonly string[]).includes(raw.status)) ? raw.status : undefined;
  const caps = schoolCaps(user);
  const [invoices, payments, aging, branches] = await withRLS(user, async (tx) => [
    await listSchoolInvoices(tx, { branchIds: ctx.branchIds, status, from: ctx.from, to: ctx.to }),
    await listSchoolPayments(tx, { branchIds: ctx.branchIds, from: ctx.from, to: ctx.to }),
    await schoolArAging(tx, { branchIds: ctx.branchIds, today: ctx.today }),
    await readableBranches(tx, user),
  ] as const);
  const billed = invoices.filter((i) => i.status !== "VOID").reduce((s, i) => s + toRupiah(i.total), 0);
  const received = payments.filter((p) => p.status === "POSTED").reduce((s, p) => s + toRupiah(p.amount) + toRupiah(p.withholdingAmount), 0);

  return (
    <>
      <PageHeader
        title="School billing"
        description={`${formatIDR(billed)} invoiced and ${formatIDR(received)} received ${ctx.from} – ${ctx.to} · ${formatIDR(aging.total)} outstanding`}
        actions={
          caps.bill ? (
            <div className="flex gap-2">
              <GenerateAllButton />
              <Button asChild size="sm" variant="outline">
                <Link href="/schools/billing/new">
                  <Plus /> Manual invoice
                </Link>
              </Button>
            </div>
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
            <Label htmlFor="status">Status</Label>
            <div className="w-44">
              <NativeSelect id="status" name="status" defaultValue={status ?? ""}>
                <option value="">All</option>
                <option value="UNPAID">Unpaid</option>
                {SCHOOL_INVOICE_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {SCHOOL_INVOICE_STATUS_LABEL[s]}
                  </option>
                ))}
              </NativeSelect>
            </div>
          </div>
        }
      />

      <Card className="mb-6 py-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Invoice</TableHead>
              <TableHead>School</TableHead>
              <TableHead>Due</TableHead>
              <TableHead className="text-right">Total</TableHead>
              <TableHead className="text-right">Owed</TableHead>
              <TableHead>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {invoices.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} className="h-24 text-center text-muted-foreground">
                  No school invoices in this range.
                </TableCell>
              </TableRow>
            ) : (
              invoices.map((i) => {
                const due = dateKeyOfDateColumn(i.dueDate);
                const owed = i.status === "VOID" ? 0 : toRupiah(i.total) - toRupiah(i.amountPaid);
                return (
                  <TableRow key={i.id} className={i.status === "VOID" ? "opacity-60" : ""}>
                    <TableCell className="whitespace-normal">
                      <Link href={`/schools/billing/${i.id}`} className="font-mono text-sm hover:underline">
                        {i.number}
                      </Link>
                      <span className="block text-xs text-muted-foreground">
                        {dateKeyOfDateColumn(i.issueDate)} · {i.description}
                      </span>
                    </TableCell>
                    <TableCell className="whitespace-normal">
                      <Link href={`/schools/${i.school.id}`} className="hover:underline">
                        {i.school.name}
                      </Link>
                      {i.contract ? <span className="block text-xs text-muted-foreground">{i.contract.number}</span> : null}
                    </TableCell>
                    <TableCell className={owed && due < ctx.today ? "text-destructive" : ""}>{due}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatIDR(toRupiah(i.total))}</TableCell>
                    <TableCell className="text-right tabular-nums">{owed ? formatIDR(owed) : "—"}</TableCell>
                    <TableCell>
                      <Badge variant={SCHOOL_INVOICE_STATUS_TONE[i.status]}>{SCHOOL_INVOICE_STATUS_LABEL[i.status]}</Badge>
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </Card>

      <h2 className="mb-2 text-lg font-semibold">Receivables aging</h2>
      <div className="mb-6">
        <AgingTable {...aging} partyLabel="School" partyHref={(id) => `/schools/${id}`} documentHref={(id) => `/schools/billing/${id}`} />
      </div>

      <Card className="py-0">
        <CardHeader className="pt-5">
          <CardTitle>Payments received</CardTitle>
        </CardHeader>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Date</TableHead>
              <TableHead>School</TableHead>
              <TableHead className="text-right">Received</TableHead>
              <TableHead className="text-right">PPh 23</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {payments.length === 0 ? (
              <TableRow>
                <TableCell colSpan={4} className="h-16 text-center text-muted-foreground">
                  No payments in this range.
                </TableCell>
              </TableRow>
            ) : (
              payments.map((p) => (
                <TableRow key={p.id} className={p.status === "VOID" ? "opacity-60" : ""}>
                  <TableCell>
                    {dateKeyOfDateColumn(p.paymentDate)}
                    <span className="block font-mono text-xs text-muted-foreground">{p.number}</span>
                  </TableCell>
                  <TableCell className="whitespace-normal">
                    {p.school.name}
                    <span className="block text-xs text-muted-foreground">
                      <Link href={`/schools/billing/${p.invoice.id}`} className="font-mono hover:underline">
                        {p.invoice.number}
                      </Link>{" "}
                      · {p.depositAccount.name}
                      {p.reference ? ` · ${p.reference}` : ""}
                      {p.status === "VOID" ? ` · void: ${p.voidReason}` : ""}
                    </span>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{formatIDR(toRupiah(p.amount))}</TableCell>
                  <TableCell className="text-right tabular-nums">{toRupiah(p.withholdingAmount) ? formatIDR(toRupiah(p.withholdingAmount)) : "—"}</TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </Card>
    </>
  );
}
