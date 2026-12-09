import Link from "next/link";
import { Plus } from "lucide-react";
import { requirePagePermission } from "@/lib/auth/guards";
import { withRLS } from "@/lib/db/with-rls";
import { DEAL_STAGE_LABEL, DEAL_STAGE_PROBABILITY, DEAL_STAGE_TONE, OPEN_DEAL_STAGES } from "@/lib/constants/schools";
import { listDeals } from "@/lib/services/schools/school.service";
import { schoolCaps, scopeIds, todayKey } from "@/lib/services/schools/school-page";
import { pipelineSummary } from "@/lib/services/schools/school-math";
import { dateKeyOfDateColumn } from "@/lib/utils/dates";
import { formatIDR, toRupiah } from "@/lib/utils/money";
import { PageHeader } from "@/components/layout/page-header";
import { DealStageSelect } from "@/components/schools/school-forms";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

export const metadata = { title: "School pipeline" };

export default async function SchoolPipelinePage() {
  const user = await requirePagePermission("schools:read");
  const caps = schoolCaps(user);
  const today = todayKey();
  const deals = await withRLS(user, (tx) => listDeals(tx, { branchIds: scopeIds(user) }));
  const summary = pipelineSummary(deals.map((d) => ({ stage: d.stage, expectedValue: toRupiah(d.expectedValue) })));
  const closed = deals.filter((d) => d.stage === "WON" || d.stage === "LOST");

  return (
    <>
      <PageHeader
        title="Pipeline"
        description={`${summary.openCount} open opportunities worth ${formatIDR(summary.openValue)} · weighted ${formatIDR(summary.weightedValue)}`}
        actions={
          caps.manage ? (
            <Button asChild size="sm">
              <Link href="/schools/list">
                <Plus /> School or opportunity
              </Link>
            </Button>
          ) : null
        }
      />
      <div className="-mx-4 flex gap-3 overflow-x-auto px-4 pb-4 sm:mx-0 sm:px-0">
        {OPEN_DEAL_STAGES.map((stage) => {
          const col = deals.filter((d) => d.stage === stage);
          const s = summary.stages.find((x) => x.stage === stage)!;
          return (
            <section key={stage} className="flex w-72 shrink-0 flex-col gap-2 rounded-lg bg-muted/40 p-2" aria-label={DEAL_STAGE_LABEL[stage]}>
              <header className="flex items-baseline justify-between px-1">
                <h2 className="text-sm font-semibold">
                  {DEAL_STAGE_LABEL[stage]} <span className="font-normal text-muted-foreground">{col.length}</span>
                </h2>
                <span className="text-xs tabular-nums text-muted-foreground">
                  {formatIDR(s.value)} · {Math.round(DEAL_STAGE_PROBABILITY[stage] * 100)}%
                </span>
              </header>
              {col.length === 0 ? <p className="px-1 py-4 text-center text-xs text-muted-foreground">Nothing here</p> : null}
              {col.map((d) => {
                const follow = d.nextFollowUpOn ? dateKeyOfDateColumn(d.nextFollowUpOn) : null;
                return (
                  <article key={d.id} className="grid gap-1.5 rounded-md border bg-card p-3 text-sm shadow-xs">
                    <Link href={`/schools/${d.school.id}`} className="font-medium hover:underline">
                      {d.school.name}
                    </Link>
                    <span className="text-xs text-muted-foreground">
                      {d.title}
                      {d.course ? ` · ${d.course.name}` : ""}
                    </span>
                    <span className="flex justify-between text-xs tabular-nums">
                      <span>{formatIDR(toRupiah(d.expectedValue))}</span>
                      <span className="text-muted-foreground">{d.expectedStudents ? `${d.expectedStudents} pupils` : ""}</span>
                    </span>
                    {d.nextStep || follow ? (
                      <span className={`text-xs ${follow && follow < today ? "text-destructive" : "text-muted-foreground"}`}>
                        {follow ? `${follow}: ` : ""}
                        {d.nextStep ?? "follow up"}
                      </span>
                    ) : null}
                    {caps.manage ? <DealStageSelect dealId={d.id} stage={d.stage} compact /> : null}
                  </article>
                );
              })}
            </section>
          );
        })}
      </div>
      {closed.length ? (
        <section className="mt-4">
          <h2 className="mb-2 text-sm font-semibold">Closed in the last 90 days</h2>
          <ul className="grid gap-1 text-sm">
            {closed.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center gap-2">
                <Badge variant={DEAL_STAGE_TONE[d.stage]}>{DEAL_STAGE_LABEL[d.stage]}</Badge>
                <Link href={`/schools/${d.school.id}`} className="hover:underline">
                  {d.school.name}
                </Link>
                <span className="text-muted-foreground">
                  {d.title} · {formatIDR(toRupiah(d.expectedValue))}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}
