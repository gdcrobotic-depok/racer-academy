import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { z } from "zod";
import { requirePagePermission } from "@/lib/auth/guards";
import { hasPermission } from "@/lib/auth/permissions";
import { withRLS } from "@/lib/db/with-rls";
import { vendorStatement } from "@/lib/services/accounting/ap.service";
import { billAccountOptions } from "@/lib/services/accounting/ap-page";
import { reportContext } from "@/lib/services/accounting/finance-page";
import { formatIDR } from "@/lib/utils/money";
import { ReportFilters } from "@/components/finance/report-filters";
import { Amount } from "@/components/finance/statement";
import { VendorForm } from "@/components/finance/ops/vendor-form";
import { PageHeader } from "@/components/layout/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export const metadata = { title: "Vendor statement" };

export default async function VendorPage({
  params,
  searchParams,
}: {
  params: Promise<{ vendorId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requirePagePermission("finance:read");
  const vendorId = z.uuid().safeParse((await params).vendorId).data;
  if (!vendorId) notFound();
  const ctx = reportContext(user, await searchParams, { from: "2000-01-01", to: new Date().toISOString().slice(0, 10) });
  const canWrite = hasPermission(user.roles, "finance:write");

  const [statement, vendor, accounts] = await withRLS(user, async (tx) => [
    await vendorStatement(tx, { vendorId, branchIds: ctx.branchIds, from: ctx.from, to: ctx.to }),
    await tx.vendor.findUnique({ where: { id: vendorId } }),
    canWrite ? await billAccountOptions(tx) : [],
  ] as const);
  if (!statement || !vendor) notFound();

  return (
    <>
      <Link href="/finance/ap/vendors" className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Vendors
      </Link>
      <PageHeader
        title={vendor.name}
        description={`${vendor.code} · terms ${vendor.paymentTermDays} days · opening ${formatIDR(statement.opening)} · closing ${formatIDR(statement.closing)}`}
      />
      <ReportFilters branches={[]} from={ctx.from} to={ctx.to} />
      <div className="grid gap-6 xl:grid-cols-[1fr_26rem]">
        <Card className="py-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead>Document</TableHead>
                <TableHead className="text-right">Billed</TableHead>
                <TableHead className="text-right">Paid</TableHead>
                <TableHead className="text-right">Balance</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              <TableRow>
                <TableCell colSpan={4} className="text-muted-foreground">
                  Opening balance
                </TableCell>
                <TableCell className="text-right">
                  <Amount value={statement.opening} />
                </TableCell>
              </TableRow>
              {statement.entries.map((e) => (
                <TableRow key={`${e.kind}-${e.id}`}>
                  <TableCell className="tabular-nums">{e.date}</TableCell>
                  <TableCell className="whitespace-normal">
                    {e.kind === "bill" ? (
                      <Link href={`/finance/ap/bills/${e.id}`} className="font-mono text-xs hover:underline">
                        {e.number}
                      </Link>
                    ) : (
                      <span className="font-mono text-xs">{e.number}</span>
                    )}
                    {e.detail ? <span className="block text-xs text-muted-foreground">{e.detail}</span> : null}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{e.charge ? formatIDR(e.charge) : ""}</TableCell>
                  <TableCell className="text-right tabular-nums">{e.credit ? formatIDR(e.credit) : ""}</TableCell>
                  <TableCell className="text-right">
                    <Amount value={e.balance} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
        {canWrite ? (
          <Card className="h-fit">
            <CardHeader>
              <CardTitle>Vendor details</CardTitle>
            </CardHeader>
            <CardContent>
              <VendorForm
                accounts={accounts}
                vendor={{
                  vendorId: vendor.id,
                  code: vendor.code,
                  name: vendor.name,
                  taxId: vendor.taxId ?? "",
                  email: vendor.email ?? "",
                  phone: vendor.phone ?? "",
                  address: vendor.address ?? "",
                  bankName: vendor.bankName ?? "",
                  bankAccountNo: vendor.bankAccountNo ?? "",
                  bankAccountName: vendor.bankAccountName ?? "",
                  paymentTermDays: vendor.paymentTermDays,
                  defaultAccountId: vendor.defaultAccountId ?? "",
                  isActive: vendor.isActive,
                }}
              />
            </CardContent>
          </Card>
        ) : null}
      </div>
    </>
  );
}
