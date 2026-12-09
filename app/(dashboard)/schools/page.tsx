import Link from "next/link";
import { requirePagePermission } from "@/lib/auth/guards";
import { withRLS } from "@/lib/db/with-rls";
import { CONTRACT_STATUS_LABEL, CONTRACT_STATUS_TONE, DEAL_STAGE_LABEL, DEAL_STAGE_PROBABILITY } from "@/lib/constants/schools";
import { schoolDashboard } from "@/lib/services/schools/school-dashboard.service";
import { readableBranches, schoolRange } from "@/lib/services/schools/school-page";
import { formatDateTime } from "@/lib/utils/dates";
import { formatIDR } from "@/lib/utils/money";
import { ReportFilters } from "@/components/finance/report-filters";
import { PageHeader } from "@/components/layout/page-header";
import { SchoolRevenueChart } from "@/components/schools/school-revenue-chart";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export const metadata = { title: "Schools" };

const pct = (v: number | null) => (v === null ? "—" : `${Math.round(v * 100)}%`);

function Stat({ label, value, sub, href }: { label: string; value: string; sub?: string; href?: string }) {
  const body = (
    <Card className="h-full gap-1 py-4">
      <CardContent className="grid gap-0.5">
        <span className="text-xs text-muted-foreground">{label}</span>
        <span className="text-xl font-semibold tabular-nums">{value}</span>
        {sub ? <span className="text-xs text-muted-foreground">{sub}</span> : null}
      </CardContent>
    </Card>
  );
  return href ? (
    <Link href={href} className="block rounded-xl hover:ring-2 hover:ring-primary/30">
      {body}
    </Link>
  ) : (
    body
  );
}

export default async function SchoolsDashboardPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requirePagePermission("schools:read");
  const ctx = schoolRange(user, await searchParams);
  const [d, branches] = await withRLS(user, async (tx) => [await schoolDashboard(tx, { branchIds: ctx.branchIds, from: ctx.from, to: ctx.to, today: ctx.today }), await readableBranches(tx, user)] as const);
  const p = d.pipeline;
  const maxFunnel = Math.max(1, ...d.funnel.map((f) => f.count));

  return (
    <>
      <PageHeader
        title="School programmes"
        description={`Extracurricular revenue stream from first contact to cash: pipeline, demos, contracts, delivery and collections. Period ${ctx.from} – ${ctx.to}.`}
      />
      <ReportFilters branches={branches} branch={ctx.branch} from={ctx.from} to={ctx.to} />

      <section className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-8">
        <Stat label="Open pipeline" value={formatIDR(p.openValue)} sub={`${p.openCount} opportunities`} href="/schools/pipeline" />
        <Stat label="Weighted forecast" value={formatIDR(p.weightedValue)} sub="value × stage probability" href="/schools/pipeline" />
        <Stat label="Win rate" value={pct(p.winRate)} sub={`${p.wonCount} won · ${p.lostCount} lost in period`} />
        <Stat label="Demos held" value={String(d.demoStats.done)} sub={`${d.demoStats.interested} interested · ${d.demoStats.participants} pupils reached`} href="/schools/demos" />
        <Stat label="Active contracts" value={String(d.delivery.activeContracts)} sub={`${formatIDR(d.delivery.activeValue)} term value`} href="/schools/contracts" />
        <Stat label="Pupils on roster" value={String(d.delivery.students)} sub={`attendance ${pct(d.delivery.attendanceRate)}`} />
        <Stat label="Invoiced / collected" value={formatIDR(d.revenue.invoiced)} sub={`${formatIDR(d.revenue.collected)} collected (${pct(d.revenue.collectionRate)})`} href="/schools/billing" />
        <Stat label="Outstanding" value={formatIDR(d.revenue.outstanding)} sub={`${formatIDR(d.revenue.overdue)} overdue`} href="/schools/billing" />
      </section>

      <section className="mb-6 grid gap-6 xl:grid-cols-[1.4fr_1fr]">
        <Card>
          <CardHeader>
            <CardTitle>Invoiced vs collected, last 12 months</CardTitle>
          </CardHeader>
          <CardContent>
            <SchoolRevenueChart data={d.series} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Funnel (opportunities opened in period)</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4">
            <div className="grid gap-2">
              {d.funnel.map((f, i) => (
                <div key={f.label} className="grid grid-cols-[6.5rem_1fr_3rem] items-center gap-2 text-sm">
                  <span className="text-muted-foreground">{f.label}</span>
                  <div className="h-5 rounded bg-muted">
                    <div className="h-5 rounded bg-[var(--viz-series-1)]" style={{ width: `${(f.count / maxFunnel) * 100}%`, minWidth: f.count ? 6 : 0 }} />
                  </div>
                  <span className="text-right tabular-nums">
                    {f.count}
                    {i > 0 && d.funnel[0]!.count ? <span className="block text-[10px] text-muted-foreground">{Math.round((f.count / d.funnel[0]!.count) * 100)}%</span> : null}
                  </span>
                </div>
              ))}
            </div>
            <table className="w-full text-xs">
              <thead className="text-left text-muted-foreground">
                <tr>
                  <th className="py-1 font-medium">Stage</th>
                  <th className="py-1 text-right font-medium">Deals</th>
                  <th className="py-1 text-right font-medium">Value</th>
                  <th className="py-1 text-right font-medium">Weighted</th>
                </tr>
              </thead>
              <tbody className="tabular-nums">
                {p.stages
                  .filter((s) => s.stage !== "LOST")
                  .map((s) => (
                    <tr key={s.stage} className="border-t">
                      <td className="py-1">
                        {DEAL_STAGE_LABEL[s.stage]} <span className="text-muted-foreground">{Math.round(DEAL_STAGE_PROBABILITY[s.stage] * 100)}%</span>
                      </td>
                      <td className="py-1 text-right">{s.count}</td>
                      <td className="py-1 text-right">{formatIDR(s.value)}</td>
                      <td className="py-1 text-right">{formatIDR(s.weighted)}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      </section>

      <Card className="mb-6 py-0">
        <CardHeader className="pt-5">
          <CardTitle>Contracts: delivery and billing</CardTitle>
        </CardHeader>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>School / contract</TableHead>
              <TableHead className="text-right">Pupils</TableHead>
              <TableHead>Sessions</TableHead>
              <TableHead className="text-right">Attendance</TableHead>
              <TableHead className="text-right">Term value</TableHead>
              <TableHead className="text-right">Invoiced</TableHead>
              <TableHead className="text-right">Collected</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {d.contracts.length === 0 ? (
              <TableRow>
                <TableCell colSpan={7} className="h-20 text-center text-muted-foreground">
                  No signed contracts yet. Start from the{" "}
                  <Link href="/schools/pipeline" className="text-primary hover:underline">
                    pipeline
                  </Link>
                  .
                </TableCell>
              </TableRow>
            ) : (
              d.contracts.map((c) => (
                <TableRow key={c.id}>
                  <TableCell className="whitespace-normal">
                    <Link href={`/schools/contracts/${c.id}`} className="font-medium hover:underline">
                      {c.school.name}
                    </Link>
                    <span className="block text-xs text-muted-foreground">
                      {c.number} · {c.title} · ends {c.endDate}
                    </span>
                    {c.status !== "ACTIVE" ? <Badge variant={CONTRACT_STATUS_TONE[c.status]}>{CONTRACT_STATUS_LABEL[c.status]}</Badge> : null}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{c.students}</TableCell>
                  <TableCell className="min-w-32">
                    <div className="h-2 rounded bg-muted" aria-hidden>
                      <div className="h-2 rounded bg-[var(--viz-series-1)]" style={{ width: `${c.planned ? Math.min(100, (c.done / c.planned) * 100) : 0}%` }} />
                    </div>
                    <span className="text-xs tabular-nums text-muted-foreground">
                      {c.done}/{c.planned} done{c.cancelled ? ` · ${c.cancelled} cancelled` : ""}
                    </span>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{pct(c.attendanceRate)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatIDR(c.value)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatIDR(c.invoiced)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatIDR(c.collected)}</TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </Card>

      <section className="grid gap-6 md:grid-cols-2 xl:grid-cols-4">
        <Card className="gap-2">
          <CardHeader>
            <CardTitle>Renewals due (60 days)</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-1 text-sm">
            {d.renewalsDue.length === 0 ? <p className="text-muted-foreground">None.</p> : null}
            {d.renewalsDue.map((r) => (
              <Link key={r.id} href={`/schools/contracts/${r.id}`} className="flex justify-between gap-2 hover:underline">
                <span className="truncate">{r.school.name}</span>
                <span className="shrink-0 tabular-nums text-muted-foreground">{r.endDate}</span>
              </Link>
            ))}
          </CardContent>
        </Card>
        <Card className="gap-2">
          <CardHeader>
            <CardTitle>Overdue follow-ups</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-1 text-sm">
            {d.overdueFollowUps.length === 0 ? <p className="text-muted-foreground">All caught up.</p> : null}
            {d.overdueFollowUps.slice(0, 8).map((f) => (
              <Link key={f.id} href={`/schools/${f.school.id}`} className="flex justify-between gap-2 hover:underline">
                <span className="truncate">{f.school.name}</span>
                <span className="shrink-0 tabular-nums text-destructive">{f.due}</span>
              </Link>
            ))}
          </CardContent>
        </Card>
        <Card className="gap-2">
          <CardHeader>
            <CardTitle>Upcoming demos</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-1 text-sm">
            {d.upcomingDemos.length === 0 ? <p className="text-muted-foreground">None in the next 30 days.</p> : null}
            {d.upcomingDemos.map((m) => (
              <Link key={m.id} href={`/schools/${m.school.id}`} className="grid hover:underline">
                <span className="truncate">{m.school.name}</span>
                <span className="text-xs text-muted-foreground">
                  {formatDateTime(m.scheduledAt, m.branch.timezone, "en-GB")}
                  {m.teacher ? ` · ${m.teacher.user.fullName}` : " · no instructor yet"}
                </span>
              </Link>
            ))}
          </CardContent>
        </Card>
        <Card className="gap-2">
          <CardHeader>
            <CardTitle>Receivables aging</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-1 text-sm tabular-nums">
            {d.aging.buckets.map((b) => (
              <p key={b.key} className="flex justify-between">
                <span className="text-muted-foreground">{b.label}</span>
                <span className={b.key !== "current" && b.amount ? "text-destructive" : ""}>{formatIDR(b.amount)}</span>
              </p>
            ))}
            <p className="mt-1 flex justify-between border-t pt-1 font-semibold">
              <span>Total</span>
              <span>{formatIDR(d.aging.total)}</span>
            </p>
          </CardContent>
        </Card>
      </section>
    </>
  );
}
