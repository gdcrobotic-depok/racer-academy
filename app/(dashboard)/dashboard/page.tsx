import Link from "next/link";
import { branchWhere, requirePagePermission } from "@/lib/auth/guards";
import { hasPermission } from "@/lib/auth/permissions";
import { withRLS } from "@/lib/db/with-rls";
import { LEAD_STATUS_LABEL, LEAD_STATUSES } from "@/lib/constants/crm";
import { formatDateTime } from "@/lib/utils/dates";
import { PageHeader } from "@/components/layout/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export const metadata = { title: "Dashboard" };

export default async function DashboardPage() {
  const user = await requirePagePermission("dashboard:view");

  if (!hasPermission(user.roles, "crm:read")) {
    return <PageHeader title={`Welcome, ${user.fullName}`} description="Finance modules arrive in a later phase." />;
  }

  const since = new Date(Date.now() - 30 * 86_400_000);
  const scope = branchWhere(user, "crm:read");

  const { byStatus, upcoming, newThisMonth } = await withRLS(user, async (tx) => {
    const [byStatus, upcoming, newThisMonth] = await Promise.all([
      tx.lead.groupBy({ by: ["status"], where: { ...scope, createdAt: { gte: since } }, _count: { _all: true } }),
      tx.trialBooking.findMany({
        where: {
          status: { in: ["BOOKED", "CONFIRMED"] },
          slot: { ...scope, startsAt: { gte: new Date(), lt: new Date(Date.now() + 7 * 86_400_000) } },
        },
        orderBy: { slot: { startsAt: "asc" } },
        take: 10,
        select: {
          id: true,
          lead: { select: { id: true, childName: true, parentName: true } },
          slot: { select: { startsAt: true, branch: { select: { code: true, timezone: true } }, room: { select: { name: true } } } },
        },
      }),
      tx.lead.count({ where: { ...scope, createdAt: { gte: since } } }),
    ]);
    return { byStatus, upcoming, newThisMonth };
  });

  const count = (s: string) => byStatus.find((b) => b.status === s)?._count._all ?? 0;
  const converted = count("CONVERTED");
  const attendedOrBeyond = count("ATTENDED") + converted;
  const conversion = attendedOrBeyond ? Math.round((converted / attendedOrBeyond) * 100) : 0;

  return (
    <>
      <PageHeader title="Dashboard" description="Lead funnel for the last 30 days." />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi label="New leads (30d)" value={newThisMonth} />
        <Kpi label="Trials booked" value={count("TRIAL_BOOKED")} />
        <Kpi label="Attended, not yet enrolled" value={count("ATTENDED")} />
        <Kpi label="Trial → enrolment" value={`${conversion}%`} hint="Converted ÷ (attended + converted)" />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-[2fr_1fr]">
        <Card>
          <CardHeader>
            <CardTitle>Upcoming trials · next 7 days</CardTitle>
          </CardHeader>
          <CardContent>
            {upcoming.length === 0 ? (
              <p className="text-sm text-muted-foreground">No trials booked yet.</p>
            ) : (
              <ul className="divide-y">
                {upcoming.map((b) => (
                  <li key={b.id} className="flex items-center justify-between gap-4 py-3 text-sm">
                    <div>
                      <Link href={`/crm/leads/${b.lead.id}`} className="font-medium hover:underline">
                        {b.lead.childName}
                      </Link>
                      <p className="text-muted-foreground">{b.lead.parentName}</p>
                    </div>
                    <div className="text-right">
                      <p>{formatDateTime(b.slot.startsAt, b.slot.branch.timezone)}</p>
                      <p className="text-muted-foreground">
                        {b.slot.branch.code} · {b.slot.room.name}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Leads by status (30d)</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-2 text-sm">
            {LEAD_STATUSES.map((s) => (
              <div key={s} className="flex justify-between">
                <span className="text-muted-foreground">{LEAD_STATUS_LABEL[s]}</span>
                <span className="font-medium tabular-nums">{count(s)}</span>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
    </>
  );
}

function Kpi({ label, value, hint }: { label: string; value: number | string; hint?: string }) {
  return (
    <Card className="gap-2 py-5">
      <CardHeader className="px-5">
        <CardDescription>{label}</CardDescription>
        <CardTitle className="text-3xl tabular-nums">{value}</CardTitle>
      </CardHeader>
      {hint ? <CardContent className="px-5 text-xs text-muted-foreground">{hint}</CardContent> : null}
    </Card>
  );
}
