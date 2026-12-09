import Link from "next/link";
import { BILLING_CYCLE_LABEL, SUBSCRIPTION_STATUS_LABEL, type InvoiceStatusValue } from "@/lib/constants/billing";
import type { StudentProfileData } from "@/lib/services/people/student-profile.loader";
import { dateKeyOfDateColumn, formatShortDate } from "@/lib/utils/dates";
import { formatIDR, toRupiah } from "@/lib/utils/money";
import { InvoiceStatusBadge } from "@/components/billing/invoice-status-badge";
import { SetupBillingForm, type PlanOption } from "@/components/billing/setup-billing-form";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export interface StudentBillingProps {
  canWrite: boolean;
  plans: PlanOption[];
  today: string;
}

/** Billing card on the back-office student page (billing:read). */
export function StudentBilling({ student, billing }: { student: StudentProfileData["student"]; billing: StudentBillingProps }) {
  const active = student.enrollments.filter((e) => e.status === "ACTIVE");
  const guardians = student.guardians.map((g) => ({ id: g.guardian.id, name: g.guardian.fullName, isBilling: g.isBillingContact }));

  return (
    <Card>
      <CardHeader>
        <CardTitle>Billing</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-5 text-sm">
        {active.length === 0 ? <p className="text-muted-foreground">No active enrolment to bill.</p> : null}
        {active.map((e) => {
          const sub = e.subscription;
          return (
            <div key={e.id} className="grid gap-2">
              <p className="font-medium">{e.batch.course.name}</p>
              {sub ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted/50 p-3">
                  <div>
                    <p>
                      {sub.plan.name} · {formatIDR(toRupiah(sub.priceOverride ?? sub.plan.price))}
                      {Number(sub.discountPercent) > 0 ? ` −${Number(sub.discountPercent)}%` : ""}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {BILLING_CYCLE_LABEL[sub.plan.cycle]} · payer {sub.guardian.fullName}
                      {sub.status === "ACTIVE" ? ` · next invoice ${formatShortDate(sub.nextBillingDate, "UTC", "en-GB")}` : ""}
                    </p>
                  </div>
                  <Badge variant={sub.status === "ACTIVE" ? "success" : "outline"}>{SUBSCRIPTION_STATUS_LABEL[sub.status]}</Badge>
                </div>
              ) : billing.canWrite ? (
                <SetupBillingForm
                  enrollmentId={e.id}
                  plans={billing.plans.filter((p) => !p.courseId || p.courseId === e.batch.course.id)}
                  guardians={guardians}
                  defaultStartDate={[dateKeyOfDateColumn(e.startDate), billing.today].sort().at(-1)!}
                />
              ) : (
                <p className="text-muted-foreground">Billing not set up.</p>
              )}
            </div>
          );
        })}

        {student.invoices.length > 0 ? (
          <div className="grid gap-2 border-t pt-4">
            <p className="font-medium">Invoices</p>
            <ul className="grid gap-2">
              {student.invoices.map((inv) => (
                <li key={inv.id} className="flex items-center justify-between gap-2">
                  <Link href={`/billing/invoices/${inv.id}`} className="hover:underline">
                    {inv.status === "DRAFT" ? "Draft" : inv.number}
                    <span className="ml-2 text-xs text-muted-foreground">due {formatShortDate(inv.dueDate, "UTC", "en-GB")}</span>
                  </Link>
                  <span className="flex items-center gap-2">
                    <span className="tabular-nums">{formatIDR(toRupiah(inv.total))}</span>
                    <InvoiceStatusBadge status={inv.status as InvoiceStatusValue} />
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
