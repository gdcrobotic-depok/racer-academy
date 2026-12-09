import Link from "next/link";
import { Plus } from "lucide-react";
import { requirePagePermission } from "@/lib/auth/guards";
import { hasPermission } from "@/lib/auth/permissions";
import { withRLS } from "@/lib/db/with-rls";
import { BILL_STATUS_LABEL, BILL_STATUSES } from "@/lib/constants/finance";
import { listBills } from "@/lib/services/accounting/ap.service";
import { financeBranches, reportContext } from "@/lib/services/accounting/finance-page";
import { dateKeyOfDateColumn } from "@/lib/utils/dates";
import { formatIDR, toRupiah } from "@/lib/utils/money";
import { ReportFilters } from "@/components/finance/report-filters";
import { BillStatusBadge } from "@/components/finance/ops/bill-status-badge";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export const metadata = { title: "Vendor bills" };

export default async function BillsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requirePagePermission("finance:read");
  const raw = await searchParams;
  const ctx = reportContext(user, raw, { from: `${new Date().getFullYear()}-01-01`, to: new Date().toISOString().slice(0, 10) });
  const status = typeof raw.status === "string" && (raw.status === "UNPAID" || (BILL_STATUSES as readonly string[]).includes(raw.status)) ? raw.status : undefined;

  const [bills, branches] = await withRLS(user, async (tx) => [
    await listBills(tx, { branchIds: ctx.branchIds, status, from: ctx.from, to: ctx.to }),
    await financeBranches(tx, user),
  ] as const);
  const unpaid = bills.filter((b) => b.status === "OPEN" || b.status === "PARTIALLY_PAID").reduce((s, b) => s + toRupiah(b.total) - toRupiah(b.amountPaid), 0);

  return (
    <>
      <PageHeader
        title="Vendor bills"
        description={`${bills.length} bill(s) dated ${ctx.from} – ${ctx.to} · ${formatIDR(unpaid)} unpaid`}
        actions={
          hasPermission(user.roles, "finance:write") ? (
            <Button asChild size="sm">
              <Link href="/finance/ap/bills/new">
                <Plus /> New bill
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
            <Label htmlFor="status">Status</Label>
            <div className="w-44">
              <NativeSelect id="status" name="status" defaultValue={status ?? ""}>
                <option value="">All</option>
                <option value="UNPAID">Unpaid (open + partial)</option>
                {BILL_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {BILL_STATUS_LABEL[s]}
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
              <TableHead>Bill</TableHead>
              <TableHead>Vendor</TableHead>
              <TableHead>Due</TableHead>
              <TableHead className="text-right">Total</TableHead>
              <TableHead className="text-right">Unpaid</TableHead>
              <TableHead>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {bills.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} className="h-24 text-center text-muted-foreground">
                  No bills.
                </TableCell>
              </TableRow>
            ) : (
              bills.map((b) => (
                <TableRow key={b.id} className={b.status === "VOID" ? "opacity-60" : ""}>
                  <TableCell>
                    <Link href={`/finance/ap/bills/${b.id}`} className="font-mono text-sm hover:underline">
                      {b.number}
                    </Link>
                    <span className="block text-xs text-muted-foreground">
                      {b.branch.code} · {dateKeyOfDateColumn(b.billDate)}
                      {b.vendorInvoiceNo ? ` · ${b.vendorInvoiceNo}` : ""}
                    </span>
                  </TableCell>
                  <TableCell>
                    <Link href={`/finance/ap/vendors/${b.vendor.id}`} className="hover:underline">
                      {b.vendor.name}
                    </Link>
                  </TableCell>
                  <TableCell>{dateKeyOfDateColumn(b.dueDate)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatIDR(toRupiah(b.total))}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {b.status === "VOID" || b.status === "DRAFT" ? "—" : formatIDR(toRupiah(b.total) - toRupiah(b.amountPaid))}
                  </TableCell>
                  <TableCell>
                    <BillStatusBadge status={b.status} />
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </Card>
    </>
  );
}
