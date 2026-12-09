import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, FilePlus2 } from "lucide-react";
import { z } from "zod";
import { requirePagePermission } from "@/lib/auth/guards";
import { hasPermission } from "@/lib/auth/permissions";
import { withRLS } from "@/lib/db/with-rls";
import {
  CONTRACT_STATUS_LABEL,
  CONTRACT_STATUS_TONE,
  DEAL_STAGE_LABEL,
  DEAL_STAGE_TONE,
  DEMO_OUTCOME_LABEL,
  DEMO_STATUS_LABEL,
  DEMO_STATUS_TONE,
  PRICING_MODEL_LABEL,
  SCHOOL_ACTIVITY_LABEL,
  SCHOOL_INVOICE_STATUS_LABEL,
  SCHOOL_INVOICE_STATUS_TONE,
  SCHOOL_LEVEL_LABEL,
} from "@/lib/constants/schools";
import { listSchoolInvoices } from "@/lib/services/schools/school-billing.service";
import { courseOptions, staffOptions, teacherOptions, todayKey } from "@/lib/services/schools/school-page";
import { getSchool } from "@/lib/services/schools/school.service";
import { dateKeyOfDateColumn, formatDateTime } from "@/lib/utils/dates";
import { formatIDR, toRupiah } from "@/lib/utils/money";
import { PageHeader } from "@/components/layout/page-header";
import { DemoForm, DemoResultForm } from "@/components/schools/demo-forms";
import { ActivityForm, ContactForm, DealForm, DealStageSelect, DeleteContactButton, SchoolForm } from "@/components/schools/school-forms";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export const metadata = { title: "School" };

export default async function SchoolPage({ params }: { params: Promise<{ schoolId: string }> }) {
  const user = await requirePagePermission("schools:read");
  const schoolId = z.uuid().safeParse((await params).schoolId).data;
  if (!schoolId) notFound();
  const [school, invoices] = await withRLS(user, async (tx) => [await getSchool(tx, schoolId), hasPermission(user.roles, "billing:read") ? await listSchoolInvoices(tx, { schoolId }) : []] as const);
  if (!school) notFound();
  const canManage = hasPermission(user.roles, "schools:write", school.branchId);
  const today = todayKey();
  const tz = school.branch.timezone;

  const [courses, teachers, staff] = canManage
    ? await Promise.all([withRLS(user, (tx) => courseOptions(tx)), withRLS(user, (tx) => teacherOptions(tx, [school.branchId])), staffOptions([school.branchId])])
    : [[], [], []];
  const openDeals = school.deals.filter((d) => d.stage !== "WON" && d.stage !== "LOST");
  const dealOptions = openDeals.map((d) => ({ id: d.id, label: d.title, schoolId: school.id }));
  const owed = invoices.filter((i) => i.status === "OPEN" || i.status === "PARTIALLY_PAID").reduce((s, i) => s + toRupiah(i.total) - toRupiah(i.amountPaid), 0);

  return (
    <>
      <Link href="/schools/list" className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Schools
      </Link>
      <PageHeader
        title={school.name}
        description={[school.code, SCHOOL_LEVEL_LABEL[school.level], school.city, school.branch.name, school.owner ? `account manager ${school.owner.fullName}` : null, school.isActive ? null : "inactive"]
          .filter(Boolean)
          .join(" · ")}
        actions={
          canManage ? (
            <Button asChild size="sm">
              <Link href={`/schools/contracts/new?school=${school.id}`}>
                <FilePlus2 /> New contract
              </Link>
            </Button>
          ) : null
        }
      />

      <div className="grid gap-6 xl:grid-cols-[1fr_24rem]">
        <div className="grid content-start gap-6">
          {/* Opportunities */}
          <Card className="gap-3">
            <CardHeader>
              <CardTitle>Opportunities</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-3">
              {school.deals.length === 0 ? <p className="text-sm text-muted-foreground">No opportunity yet.</p> : null}
              {school.deals.map((d) => (
                <div key={d.id} className="grid gap-2 rounded-md border p-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="font-medium">{d.title}</p>
                      <p className="text-xs text-muted-foreground">
                        {formatIDR(toRupiah(d.expectedValue))}
                        {d.expectedStudents ? ` · ${d.expectedStudents} pupils` : ""}
                        {d.course ? ` · ${d.course.name}` : ""}
                        {d.expectedStartDate ? ` · start ${dateKeyOfDateColumn(d.expectedStartDate)}` : ""}
                        {d.owner ? ` · ${d.owner.fullName}` : ""}
                      </p>
                      {d.nextStep || d.nextFollowUpOn ? (
                        <p className={`text-xs ${d.nextFollowUpOn && dateKeyOfDateColumn(d.nextFollowUpOn) < today ? "text-destructive" : "text-muted-foreground"}`}>
                          Next: {d.nextFollowUpOn ? `${dateKeyOfDateColumn(d.nextFollowUpOn)} — ` : ""}
                          {d.nextStep ?? "follow up"}
                        </p>
                      ) : null}
                      {d.lostReason ? <p className="text-xs text-destructive">Lost: {d.lostReason}</p> : null}
                    </div>
                    {canManage ? (
                      <div className="w-44">
                        <DealStageSelect dealId={d.id} stage={d.stage} />
                      </div>
                    ) : (
                      <Badge variant={DEAL_STAGE_TONE[d.stage]}>{DEAL_STAGE_LABEL[d.stage]}</Badge>
                    )}
                  </div>
                  {canManage ? (
                    <details>
                      <summary className="cursor-pointer text-xs text-primary">Edit</summary>
                      <div className="pt-3">
                        <DealForm
                          schoolId={school.id}
                          courses={courses}
                          staff={staff}
                          deal={{
                            dealId: d.id,
                            title: d.title,
                            courseId: d.courseId,
                            expectedStudents: d.expectedStudents,
                            expectedValue: toRupiah(d.expectedValue),
                            expectedStartDate: d.expectedStartDate ? dateKeyOfDateColumn(d.expectedStartDate) : null,
                            ownerId: d.ownerId,
                            nextStep: d.nextStep,
                            nextFollowUpOn: d.nextFollowUpOn ? dateKeyOfDateColumn(d.nextFollowUpOn) : null,
                          }}
                        />
                      </div>
                    </details>
                  ) : null}
                </div>
              ))}
              {canManage ? (
                <details className="rounded-md border border-dashed p-3">
                  <summary className="cursor-pointer text-sm font-medium text-primary">+ New opportunity</summary>
                  <div className="pt-3">
                    <DealForm schoolId={school.id} courses={courses} staff={staff} />
                  </div>
                </details>
              ) : null}
            </CardContent>
          </Card>

          {/* Demos */}
          <Card className="gap-3">
            <CardHeader>
              <CardTitle>Robotics demos</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-3">
              {school.demos.length === 0 ? <p className="text-sm text-muted-foreground">No demo yet.</p> : null}
              {school.demos.map((m) => (
                <div key={m.id} className="grid gap-2 rounded-md border p-3 text-sm">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="font-medium">
                        {formatDateTime(m.scheduledAt, tz, "en-GB")} · {m.durationMinutes} min
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {[m.location, m.audience, m.teacher?.user.fullName ?? "no instructor yet", m.expectedParticipants ? `${m.expectedParticipants} expected` : null, m.kitsNote]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                      {m.status === "DONE" ? (
                        <p className="text-xs">
                          {m.outcome ? DEMO_OUTCOME_LABEL[m.outcome] : ""}
                          {m.actualParticipants ? ` · ${m.actualParticipants} participants` : ""}
                          {m.feedback ? ` — ${m.feedback}` : ""}
                        </p>
                      ) : null}
                    </div>
                    <Badge variant={DEMO_STATUS_TONE[m.status]}>{DEMO_STATUS_LABEL[m.status]}</Badge>
                  </div>
                  {canManage && m.status === "SCHEDULED" ? <DemoResultForm demoId={m.id} expected={m.expectedParticipants} /> : null}
                </div>
              ))}
              {canManage ? (
                <details className="rounded-md border border-dashed p-3">
                  <summary className="cursor-pointer text-sm font-medium text-primary">+ Schedule a demo</summary>
                  <div className="pt-3">
                    <DemoForm schoolId={school.id} deals={dealOptions} teachers={teachers} today={today} />
                  </div>
                </details>
              ) : null}
            </CardContent>
          </Card>

          {/* Contracts & invoices */}
          <Card className="gap-3">
            <CardHeader>
              <CardTitle>Contracts</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-2 text-sm">
              {school.contracts.length === 0 ? <p className="text-muted-foreground">No contract yet.</p> : null}
              {school.contracts.map((c) => (
                <Link key={c.id} href={`/schools/contracts/${c.id}`} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3 hover:bg-muted/40">
                  <span>
                    <span className="font-medium">{c.title}</span>
                    <span className="block text-xs text-muted-foreground">
                      {c.number} · {c.academicYear}
                      {c.termLabel ? ` ${c.termLabel}` : ""} · {dateKeyOfDateColumn(c.startDate)} – {dateKeyOfDateColumn(c.endDate)} · {PRICING_MODEL_LABEL[c.pricingModel]}
                    </span>
                  </span>
                  <Badge variant={CONTRACT_STATUS_TONE[c.status]}>{CONTRACT_STATUS_LABEL[c.status]}</Badge>
                </Link>
              ))}
            </CardContent>
          </Card>

          {invoices.length ? (
            <Card className="gap-3">
              <CardHeader>
                <CardTitle>Invoices · {formatIDR(owed)} owed</CardTitle>
              </CardHeader>
              <CardContent className="grid gap-1 text-sm">
                {invoices.slice(0, 12).map((i) => (
                  <Link key={i.id} href={`/schools/billing/${i.id}`} className="flex flex-wrap items-center justify-between gap-2 hover:underline">
                    <span>
                      <span className="font-mono text-xs">{i.number}</span> · {i.description}
                    </span>
                    <span className="flex items-center gap-2 tabular-nums">
                      {formatIDR(toRupiah(i.total))}
                      <Badge variant={SCHOOL_INVOICE_STATUS_TONE[i.status]}>{SCHOOL_INVOICE_STATUS_LABEL[i.status]}</Badge>
                    </span>
                  </Link>
                ))}
              </CardContent>
            </Card>
          ) : null}
        </div>

        <div className="grid content-start gap-6">
          <Card className="gap-3">
            <CardHeader>
              <CardTitle>Contacts</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-3 text-sm">
              {school.contacts.length === 0 ? <p className="text-muted-foreground">No contacts yet.</p> : null}
              {school.contacts.map((c) => (
                <div key={c.id} className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-medium">
                      {c.fullName}
                      {c.isPrimary ? <Badge variant="info" className="ml-1">Main</Badge> : null}
                      {c.isBilling ? <Badge variant="outline" className="ml-1">Billing</Badge> : null}
                    </p>
                    <p className="text-xs text-muted-foreground">{[c.position, c.phone, c.email].filter(Boolean).join(" · ")}</p>
                  </div>
                  {canManage ? <DeleteContactButton contactId={c.id} /> : null}
                </div>
              ))}
              {canManage ? <ContactForm schoolId={school.id} /> : null}
              <p className="border-t pt-2 text-xs text-muted-foreground">
                {[school.address, school.phone, school.email, school.npwp ? `NPWP ${school.npwp}` : null, school.studentPopulation ? `${school.studentPopulation} pupils` : null]
                  .filter(Boolean)
                  .join(" · ") || "No address on file."}
              </p>
            </CardContent>
          </Card>

          <Card className="gap-3">
            <CardHeader>
              <CardTitle>Activity</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-3">
              {canManage ? <ActivityForm schoolId={school.id} deals={openDeals.map((d) => ({ id: d.id, label: d.title }))} /> : null}
              <ol className="grid gap-2 text-sm">
                {school.activities.length === 0 ? <li className="text-muted-foreground">Nothing logged yet.</li> : null}
                {school.activities.map((a) => (
                  <li key={a.id} className="border-l-2 pl-3">
                    <p className="text-xs text-muted-foreground">
                      {formatDateTime(a.occurredAt, tz, "en-GB")} · {SCHOOL_ACTIVITY_LABEL[a.type]}
                      {a.actor ? ` · ${a.actor.fullName}` : ""}
                    </p>
                    <p className="whitespace-pre-line">{a.summary}</p>
                  </li>
                ))}
              </ol>
            </CardContent>
          </Card>

          {canManage ? (
            <details className="rounded-xl border bg-card p-4">
              <summary className="cursor-pointer text-sm font-medium">Edit school details</summary>
              <div className="pt-3">
                <SchoolForm
                  branches={[{ id: school.branchId, label: school.branch.name }]}
                  staff={staff}
                  school={{
                    schoolId: school.id,
                    branchId: school.branchId,
                    name: school.name,
                    level: school.level,
                    address: school.address,
                    city: school.city,
                    phone: school.phone,
                    email: school.email,
                    npwp: school.npwp,
                    studentPopulation: school.studentPopulation,
                    ownerId: school.ownerId,
                    notes: school.notes,
                    isActive: school.isActive,
                  }}
                />
              </div>
            </details>
          ) : null}
        </div>
      </div>
    </>
  );
}
