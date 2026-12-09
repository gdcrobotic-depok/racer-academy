import Link from "next/link";
import { requirePagePermission } from "@/lib/auth/guards";
import { financeBranchIds } from "@/lib/auth/finance-scope";
import { hasPermission } from "@/lib/auth/permissions";
import { withRLS } from "@/lib/db/with-rls";
import { listVendors } from "@/lib/services/accounting/ap.service";
import { billAccountOptions } from "@/lib/services/accounting/ap-page";
import { formatIDR } from "@/lib/utils/money";
import { VendorForm } from "@/components/finance/ops/vendor-form";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export const metadata = { title: "Vendors" };

export default async function VendorsPage() {
  const user = await requirePagePermission("finance:read");
  const canWrite = hasPermission(user.roles, "finance:write");
  const [vendors, accounts] = await withRLS(user, async (tx) => [
    await listVendors(tx, { includeInactive: true, branchIds: financeBranchIds(user) }),
    canWrite ? await billAccountOptions(tx) : [],
  ] as const);

  return (
    <>
      <PageHeader title="Vendors" description={`${vendors.length} vendor(s) · shared by all branches`} />
      <div className="grid gap-6 xl:grid-cols-[1fr_26rem]">
        <Card className="py-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Vendor</TableHead>
                <TableHead>Contact</TableHead>
                <TableHead>Terms</TableHead>
                <TableHead className="text-right">Owed</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {vendors.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={4} className="h-24 text-center text-muted-foreground">
                    No vendors yet.
                  </TableCell>
                </TableRow>
              ) : (
                vendors.map((v) => (
                  <TableRow key={v.id} className={v.isActive ? "" : "opacity-60"}>
                    <TableCell>
                      <Link href={`/finance/ap/vendors/${v.id}`} className="font-medium hover:underline">
                        {v.name}
                      </Link>
                      <span className="block font-mono text-xs text-muted-foreground">
                        {v.code}
                        {v.taxId ? ` · NPWP ${v.taxId}` : ""}
                      </span>
                      {!v.isActive ? <Badge variant="outline">Inactive</Badge> : null}
                    </TableCell>
                    <TableCell className="text-sm whitespace-normal">
                      {[v.phone, v.email].filter(Boolean).join(" · ") || "—"}
                      {v.bankName ? <span className="block text-xs text-muted-foreground">{`${v.bankName} ${v.bankAccountNo ?? ""}`}</span> : null}
                    </TableCell>
                    <TableCell>{v.paymentTermDays} days</TableCell>
                    <TableCell className="text-right tabular-nums">{v.openBalance ? formatIDR(v.openBalance) : "—"}</TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </Card>
        {canWrite ? (
          <Card className="h-fit">
            <CardHeader>
              <CardTitle>Add vendor</CardTitle>
            </CardHeader>
            <CardContent>
              <VendorForm accounts={accounts} />
            </CardContent>
          </Card>
        ) : null}
      </div>
    </>
  );
}
