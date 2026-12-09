import Link from "next/link";
import { requirePagePermission } from "@/lib/auth/guards";
import { withRLS } from "@/lib/db/with-rls";
import { DEMO_OUTCOME_LABEL, DEMO_STATUS_LABEL, DEMO_STATUS_TONE } from "@/lib/constants/schools";
import { listDemos } from "@/lib/services/schools/school.service";
import { openDealOptions, schoolCaps, schoolOptions, scopeIds, teacherOptions, todayKey } from "@/lib/services/schools/school-page";
import { formatDateTime } from "@/lib/utils/dates";
import { PageHeader } from "@/components/layout/page-header";
import { DemoForm, DemoResultForm } from "@/components/schools/demo-forms";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export const metadata = { title: "School demos" };

export default async function SchoolDemosPage() {
  const user = await requirePagePermission("schools:read");
  const caps = schoolCaps(user);
  const ids = scopeIds(user);
  const today = todayKey();
  const now = Date.now();
  const [demos, schools, deals, teachers] = await withRLS(user, async (tx) => [
    await listDemos(tx, { branchIds: ids, from: new Date(now - 60 * 86_400_000), to: new Date(now + 90 * 86_400_000) }),
    caps.manage ? await schoolOptions(tx, scopeIds(user, "schools:write")) : [],
    caps.manage ? await openDealOptions(tx, scopeIds(user, "schools:write")) : [],
    caps.manage ? await teacherOptions(tx, scopeIds(user, "schools:write")) : [],
  ] as const);
  const upcoming = demos.filter((d) => d.status === "SCHEDULED");
  const past = demos.filter((d) => d.status !== "SCHEDULED").reverse();
  const held = past.filter((d) => d.status === "DONE");

  return (
    <>
      <PageHeader
        title="Robotics demos"
        description={`${upcoming.length} scheduled · ${held.length} held in the last 60 days (${held.filter((d) => d.outcome === "INTERESTED").length} interested)`}
      />
      <div className="grid gap-6 xl:grid-cols-[1fr_26rem]">
        <div className="grid content-start gap-6">
          <Card className="py-0">
            <CardHeader className="pt-5">
              <CardTitle>Upcoming</CardTitle>
            </CardHeader>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>When</TableHead>
                  <TableHead>School</TableHead>
                  <TableHead>Instructor</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {upcoming.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={4} className="h-20 text-center text-muted-foreground">
                      No demos scheduled.
                    </TableCell>
                  </TableRow>
                ) : (
                  upcoming.map((d) => (
                    <TableRow key={d.id} className="align-top">
                      <TableCell>
                        {formatDateTime(d.scheduledAt, d.branch.timezone, "en-GB")}
                        <span className="block text-xs text-muted-foreground">{d.durationMinutes} min</span>
                      </TableCell>
                      <TableCell className="whitespace-normal">
                        <Link href={`/schools/${d.school.id}`} className="font-medium hover:underline">
                          {d.school.name}
                        </Link>
                        <span className="block text-xs text-muted-foreground">{[d.location, d.audience, d.expectedParticipants ? `${d.expectedParticipants} expected` : null].filter(Boolean).join(" · ")}</span>
                      </TableCell>
                      <TableCell>{d.teacher?.user.fullName ?? <span className="text-destructive">Not assigned</span>}</TableCell>
                      <TableCell>{caps.manage ? <DemoResultForm demoId={d.id} expected={d.expectedParticipants} /> : null}</TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </Card>
          <Card className="py-0">
            <CardHeader className="pt-5">
              <CardTitle>Recent results</CardTitle>
            </CardHeader>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>When</TableHead>
                  <TableHead>School</TableHead>
                  <TableHead>Result</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {past.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={3} className="h-20 text-center text-muted-foreground">
                      Nothing yet.
                    </TableCell>
                  </TableRow>
                ) : (
                  past.map((d) => (
                    <TableRow key={d.id}>
                      <TableCell>{formatDateTime(d.scheduledAt, d.branch.timezone, "en-GB")}</TableCell>
                      <TableCell className="whitespace-normal">
                        <Link href={`/schools/${d.school.id}`} className="hover:underline">
                          {d.school.name}
                        </Link>
                        {d.feedback ? <span className="block text-xs text-muted-foreground">{d.feedback}</span> : null}
                      </TableCell>
                      <TableCell>
                        <Badge variant={DEMO_STATUS_TONE[d.status]}>{DEMO_STATUS_LABEL[d.status]}</Badge>{" "}
                        {d.outcome ? <span className="text-sm">{DEMO_OUTCOME_LABEL[d.outcome]}</span> : null}
                        {d.actualParticipants ? <span className="block text-xs text-muted-foreground">{d.actualParticipants} participants</span> : null}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </Card>
        </div>
        {caps.manage ? (
          <Card className="h-fit">
            <CardHeader>
              <CardTitle>Schedule a demo</CardTitle>
            </CardHeader>
            <CardContent>
              {schools.length ? (
                <DemoForm schools={schools} deals={deals} teachers={teachers} today={today} />
              ) : (
                <p className="text-sm text-muted-foreground">
                  Add a school first under{" "}
                  <Link href="/schools/list" className="text-primary hover:underline">
                    Schools
                  </Link>
                  .
                </p>
              )}
            </CardContent>
          </Card>
        ) : null}
      </div>
    </>
  );
}
