import { branchWhere, requirePagePermission } from "@/lib/auth/guards";
import { branchScope, hasPermission } from "@/lib/auth/permissions";
import { withRLS } from "@/lib/db/with-rls";
import { BILLING_CYCLE_LABEL } from "@/lib/constants/billing";
import { formatIDR, toRupiah } from "@/lib/utils/money";
import { PlanForm } from "@/components/billing/plan-form";
import { TogglePlanButton } from "@/components/billing/toggle-plan-button";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export const metadata = { title: "Billing plans" };

export default async function PlansPage() {
  const user = await requirePagePermission("billing:read");
  const scope = branchWhere(user, "billing:read");
  const canWrite = hasPermission(user.roles, "billing:write");

  const { plans, courses, branches } = await withRLS(user, async (tx) => {
    const [plans, courses, branches] = await Promise.all([
      tx.billingPlan.findMany({
        where: scope.branchId ? { OR: [{ branchId: null }, { branchId: scope.branchId }] } : {},
        orderBy: [{ isActive: "desc" }, { code: "asc" }],
        select: {
          id: true,
          code: true,
          name: true,
          cycle: true,
          price: true,
          termMonths: true,
          sessionsIncluded: true,
          registrationFee: true,
          taxRate: true,
          isActive: true,
          course: { select: { name: true } },
          branch: { select: { code: true } },
          _count: { select: { subscriptions: { where: { status: "ACTIVE" } } } },
        },
      }),
      tx.course.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
      tx.branch.findMany({
        where: { isActive: true, ...(scope.branchId ? { id: scope.branchId } : {}) },
        orderBy: { name: "asc" },
        select: { id: true, name: true },
      }),
    ]);
    return { plans, courses, branches };
  });

  return (
    <>
      <PageHeader title="Billing plans" description="Prices used when billing is set up for an enrolment." />
      <div className="grid gap-6 xl:grid-cols-[1fr_22rem]">
        <Card className="py-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Plan</TableHead>
                <TableHead>Cycle</TableHead>
                <TableHead className="text-right">Price</TableHead>
                <TableHead className="text-right">Registration</TableHead>
                <TableHead>Active subs</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {plans.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="h-24 text-center text-muted-foreground">
                    No plans yet.
                  </TableCell>
                </TableRow>
              ) : (
                plans.map((p) => (
                  <TableRow key={p.id} className={p.isActive ? "" : "opacity-60"}>
                    <TableCell>
                      <span className="font-medium">{p.name}</span>
                      <span className="block text-xs text-muted-foreground">
                        {p.code} · {p.course?.name ?? "any course"} · {p.branch?.code ?? "all branches"}
                      </span>
                    </TableCell>
                    <TableCell>
                      {BILLING_CYCLE_LABEL[p.cycle]}
                      {p.termMonths ? ` · ${p.termMonths} mo` : ""}
                      {p.sessionsIncluded ? ` · ${p.sessionsIncluded} sessions` : ""}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatIDR(toRupiah(p.price))}
                      {Number(p.taxRate) > 0 ? <span className="block text-xs text-muted-foreground">+{Number(p.taxRate) * 100}% tax</span> : null}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{formatIDR(toRupiah(p.registrationFee))}</TableCell>
                    <TableCell>{p._count.subscriptions}</TableCell>
                    <TableCell>
                      {canWrite ? (
                        <TogglePlanButton planId={p.id} isActive={p.isActive} />
                      ) : (
                        <Badge variant={p.isActive ? "success" : "outline"}>{p.isActive ? "Active" : "Inactive"}</Badge>
                      )}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </Card>
        {canWrite ? (
          <Card className="h-fit">
            <CardHeader>
              <CardTitle>New plan</CardTitle>
            </CardHeader>
            <CardContent>
              <PlanForm courses={courses} branches={branches} allowAllBranches={branchScope(user.roles, "billing:write").all} />
            </CardContent>
          </Card>
        ) : null}
      </div>
    </>
  );
}
