import { branchWhere, requirePagePermission } from "@/lib/auth/guards";
import { hasPermission } from "@/lib/auth/permissions";
import { withRLS } from "@/lib/db/with-rls";
import { KIT_STATUS_LABEL, KIT_STATUSES } from "@/lib/constants/operations";
import { listKits } from "@/lib/services/operations/kit.service";
import { dateKeyOfDateColumn } from "@/lib/utils/dates";
import { KitForm } from "@/components/inventory/kit-form";
import { KitRow } from "@/components/inventory/kit-row";
import { KitTypeForm } from "@/components/inventory/kit-type-form";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export const metadata = { title: "Kits" };

export default async function KitsPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const user = await requirePagePermission("classes:manage");
  const { status: rawStatus } = await searchParams;
  const status = KIT_STATUSES.find((s) => s === rawStatus);
  const scope = branchWhere(user, "classes:manage");

  const { kits, branches, kitTypes } = await withRLS(user, async (tx) => {
    const [kits, branches, kitTypes] = await Promise.all([
      listKits(tx, { branchFilter: scope, status }),
      tx.branch.findMany({
        where: { isActive: true, ...(scope.branchId ? { id: scope.branchId } : {}) },
        orderBy: { name: "asc" },
        select: { id: true, name: true },
      }),
      tx.kitType.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    ]);
    return { kits, branches, kitTypes };
  });

  // kit_types is catalogue data — RLS only lets SUPER_ADMIN (settings:manage) write it.
  const canManageTypes = hasPermission(user.roles, "settings:manage");
  const counts = kits.reduce<Record<string, number>>((acc, k) => ({ ...acc, [k.status]: (acc[k.status] ?? 0) + 1 }), {});

  return (
    <>
      <PageHeader
        title="Robotics kits"
        description={
          status
            ? `${kits.length} ${KIT_STATUS_LABEL[status]!.toLowerCase()}`
            : Object.entries(counts)
                .map(([s, n]) => `${n} ${KIT_STATUS_LABEL[s]!.toLowerCase()}`)
                .join(" · ") || "No kits registered yet"
        }
      />
      <div className="grid gap-6 xl:grid-cols-[1fr_22rem]">
        <Card className="gap-4 py-4">
          <CardContent className="px-4">
            <form className="flex gap-2">
              <div className="w-48">
                <NativeSelect name="status" defaultValue={status ?? ""} aria-label="Filter by status">
                  <option value="">All statuses</option>
                  {KIT_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {KIT_STATUS_LABEL[s]}
                    </option>
                  ))}
                </NativeSelect>
              </div>
              <Button type="submit" variant="secondary">
                Filter
              </Button>
            </form>
          </CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Serial</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Branch</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>With</TableHead>
                <TableHead className="w-24">
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {kits.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="h-24 text-center text-muted-foreground">
                    No kits.
                  </TableCell>
                </TableRow>
              ) : (
                kits.map((k) => {
                  const holder = k.assignments[0];
                  return (
                    <KitRow
                      key={k.id}
                      branches={branches}
                      kitTypes={kitTypes}
                      kit={{
                        id: k.id,
                        serialNumber: k.serialNumber,
                        assetTag: k.assetTag,
                        status: k.status,
                        condition: k.condition,
                        purchaseDate: k.purchaseDate ? dateKeyOfDateColumn(k.purchaseDate) : null,
                        purchaseCost: k.purchaseCost === null ? null : Number(k.purchaseCost),
                        notes: k.notes,
                        branchId: k.branchId,
                        kitTypeId: k.kitTypeId,
                        branchCode: k.branch.code,
                        kitTypeName: k.kitType.name,
                        holder: holder
                          ? `${holder.student?.fullName ?? "—"}${holder.batch ? ` · ${holder.batch.code}` : ""}`
                          : null,
                      }}
                    />
                  );
                })
              )}
            </TableBody>
          </Table>
        </Card>

        <div className="grid h-fit gap-6">
          <Card className="h-fit">
            <CardHeader>
              <CardTitle>Register a kit</CardTitle>
            </CardHeader>
            <CardContent>
              <KitForm branches={branches} kitTypes={kitTypes} />
            </CardContent>
          </Card>

          {canManageTypes ? (
            <Card className="h-fit">
              <CardHeader>
                <CardTitle>Add kit type</CardTitle>
              </CardHeader>
              <CardContent>
                <KitTypeForm />
              </CardContent>
            </Card>
          ) : null}
        </div>
      </div>
    </>
  );
}
