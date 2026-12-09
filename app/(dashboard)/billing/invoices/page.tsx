import Link from "next/link";
import { Plus, Search } from "lucide-react";
import { branchWhere, requirePagePermission } from "@/lib/auth/guards";
import { hasPermission } from "@/lib/auth/permissions";
import { withRLS } from "@/lib/db/with-rls";
import { INVOICE_STATUS_LABEL, INVOICE_STATUSES } from "@/lib/constants/billing";
import { listInvoices } from "@/lib/services/billing/invoice.service";
import { outstandingOf } from "@/lib/services/billing/invoice-math";
import { formatShortDate } from "@/lib/utils/dates";
import { formatIDR, toRupiah } from "@/lib/utils/money";
import { invoiceListQuerySchema } from "@/lib/validations/billing";
import { DateRangeFields } from "@/components/billing/date-range-fields";
import { InvoiceStatusBadge } from "@/components/billing/invoice-status-badge";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export const metadata = { title: "Invoices" };
const PAGE_SIZE = 30;

export default async function InvoicesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requirePagePermission("billing:read");
  const query = invoiceListQuerySchema.parse(await searchParams);
  const { rows, total, outstanding } = await withRLS(user, (tx) =>
    listInvoices(tx, { branchFilter: branchWhere(user, "billing:read"), ...query, pageSize: PAGE_SIZE }),
  );
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const href = (page: number) => {
    const p = new URLSearchParams();
    if (query.q) p.set("q", query.q);
    if (query.status) p.set("status", query.status);
    if (query.from) p.set("from", query.from);
    if (query.to) p.set("to", query.to);
    if (query.from || query.to) p.set("dateBy", query.dateBy);
    p.set("page", String(page));
    return `/billing/invoices?${p}`;
  };
  const rangeLabel =
    query.from || query.to ? ` · ${query.dateBy === "due" ? "due" : "issued"} ${query.from ?? "…"} to ${query.to ?? "…"}` : "";

  return (
    <>
      <PageHeader
        title="Invoices"
        description={`${total} invoice${total === 1 ? "" : "s"}${rangeLabel} · outstanding ${formatIDR(outstanding)}`}
        actions={
          hasPermission(user.roles, "billing:write") ? (
            <Button asChild size="sm">
              <Link href="/billing/invoices/new">
                <Plus /> New invoice
              </Link>
            </Button>
          ) : null
        }
      />
      <Card className="gap-4 py-4">
        <CardContent className="px-4">
          <form role="search" className="grid gap-3">
            <div className="flex flex-col gap-2 sm:flex-row">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input name="q" defaultValue={query.q} placeholder="Invoice number, parent or student" className="pl-9" aria-label="Search invoices" />
              </div>
              <div className="sm:w-48">
                <NativeSelect name="status" defaultValue={query.status ?? ""} aria-label="Status">
                  <option value="">All statuses</option>
                  {INVOICE_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {INVOICE_STATUS_LABEL[s]}
                    </option>
                  ))}
                </NativeSelect>
              </div>
            </div>
            <div className="flex flex-wrap items-end gap-2">
              <DateRangeFields
                from={query.from}
                to={query.to}
                basis={{
                  name: "dateBy",
                  value: query.dateBy,
                  options: [
                    { value: "issue", label: "Issue date" },
                    { value: "due", label: "Due date" },
                  ],
                }}
              />
              <Button type="submit" variant="secondary">
                Filter
              </Button>
              {query.from || query.to || query.q || query.status ? (
                <Button asChild variant="ghost">
                  <Link href="/billing/invoices">Clear</Link>
                </Button>
              ) : null}
            </div>
          </form>
        </CardContent>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Invoice</TableHead>
              <TableHead>Bill to</TableHead>
              <TableHead>Due</TableHead>
              <TableHead className="text-right">Total</TableHead>
              <TableHead className="text-right">Balance</TableHead>
              <TableHead>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} className="h-24 text-center text-muted-foreground">
                  No invoices.
                </TableCell>
              </TableRow>
            ) : (
              rows.map((inv) => (
                <TableRow key={inv.id}>
                  <TableCell>
                    <Link href={`/billing/invoices/${inv.id}`} className="font-medium hover:underline">
                      {inv.status === "DRAFT" ? "Draft" : inv.number}
                    </Link>
                    <span className="block text-xs text-muted-foreground">
                      {inv.branch.code} · {formatShortDate(inv.issueDate, "UTC", "en-GB")}
                    </span>
                  </TableCell>
                  <TableCell>
                    {inv.guardian.fullName}
                    {inv.student ? <span className="block text-xs text-muted-foreground">{inv.student.fullName}</span> : null}
                  </TableCell>
                  <TableCell>{formatShortDate(inv.dueDate, "UTC", "en-GB")}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatIDR(toRupiah(inv.total))}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatIDR(outstandingOf(inv))}
                  </TableCell>
                  <TableCell>
                    <InvoiceStatusBadge status={inv.status} />
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
        {pages > 1 ? (
          <CardContent className="flex items-center justify-between px-4 text-sm text-muted-foreground">
            <span>
              Page {query.page} of {pages}
            </span>
            <div className="flex gap-2">
              {query.page > 1 ? (
                <Button asChild variant="outline" size="sm">
                  <Link href={href(query.page - 1)}>Previous</Link>
                </Button>
              ) : null}
              {query.page < pages ? (
                <Button asChild variant="outline" size="sm">
                  <Link href={href(query.page + 1)}>Next</Link>
                </Button>
              ) : null}
            </div>
          </CardContent>
        ) : null}
      </Card>
    </>
  );
}
