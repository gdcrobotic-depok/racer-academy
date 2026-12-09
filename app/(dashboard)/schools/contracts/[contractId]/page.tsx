import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { z } from "zod";
import { requirePagePermission } from "@/lib/auth/guards";
import { hasPermission } from "@/lib/auth/permissions";
import { withRLS } from "@/lib/db/with-rls";
import {
  CONTRACT_STATUS_LABEL,
  CONTRACT_STATUS_TONE,
  DAY_LABEL,
  PRICING_MODEL_LABEL,
  SCHOOL_INVOICE_STATUS_LABEL,
  SCHOOL_INVOICE_STATUS_TONE,
} from "@/lib/constants/schools";
import { getContract, parseWeeklySchedule } from "@/lib/services/schools/contract.service";
import { contractValue, instalmentPlan } from "@/lib/services/schools/school-math";
import { todayKey } from "@/lib/services/schools/school-page";
import { dateKeyOfDateColumn, formatDateTime } from "@/lib/utils/dates";
import { formatIDR, toRupiah } from "@/lib/utils/money";
import { PageHeader } from "@/components/layout/page-header";
import { ContractActions, RosterImport, WithdrawButton } from "@/components/schools/contract-actions";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export const metadata = { title: "School contract" };

export default async function ContractPage({ params }: { params: Promise<{ contractId: string }> }) {
  const user = await requirePagePermission("schools:read");
  const contractId = z.uuid().safeParse((await params).contractId).data;
  if (!contractId) notFound();
  const c = await withRLS(user, (tx) => getContract(tx, contractId));
  if (!c) notFound();
  const canManage = hasPermission(user.roles, "schools:write", c.branchId);
  const canBill = hasPermission(user.roles, "billing:write", c.branchId);
  const today = todayKey();
  const tz = c.branch.timezone;
  const startKey = dateKeyOfDateColumn(c.startDate);
  const endKey = dateKeyOfDateColumn(c.endDate);
  const schedule = parseWeeklySchedule(c.weeklySchedule);
  const enrollments = c.batch?.enrollments ?? [];
  const active = enrollments.filter((e) => e.status === "ACTIVE");
  const sessions = c.batch?.sessions ?? [];
  const done = sessions.filter((s) => s.status === "COMPLETED").length;
  const cancelled = sessions.filter((s) => s.status === "CANCELLED").length;
  const upcoming = sessions.filter((s) => s.status === "SCHEDULED" && s.startsAt.getTime() >= Date.now()).slice(0, 6);
  const value = contractValue({
    pricingModel: c.pricingModel,
    startKey,
    endKey,
    pricePerStudent: toRupiah(c.pricePerStudent),
    flatFee: toRupiah(c.flatFee),
    students: active.length,
    minStudents: c.minBilledStudents,
  });
  const invoiced = c.invoices.filter((i) => i.status !== "VOID").reduce((s, i) => s + toRupiah(i.total), 0);
  const collected = c.invoices.filter((i) => i.status !== "VOID").reduce((s, i) => s + toRupiah(i.amountPaid), 0);
  const plan = c.pricingModel === "FLAT_PER_TERM" ? instalmentPlan({ startKey, endKey, flatFee: toRupiah(c.flatFee), count: c.installments }) : [];
  const billedKeys = new Set(c.invoices.filter((i) => i.status !== "VOID").map((i) => i.periodKey));

  return (
    <>
      <Link href="/schools/contracts" className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Contracts
      </Link>
      <PageHeader
        title={`${c.school.name} — ${c.title}`}
        description={`${c.number} · ${c.academicYear}${c.termLabel ? ` ${c.termLabel}` : ""} · ${startKey} – ${endKey} · ${c.course.name} · instructor ${c.teacherName}`}
      />
      <div className="mb-4 flex flex-wrap items-center gap-2 text-sm">
        <Badge variant={CONTRACT_STATUS_TONE[c.status]}>{CONTRACT_STATUS_LABEL[c.status]}</Badge>
        {c.signedAt ? <span className="text-muted-foreground">Signed {dateKeyOfDateColumn(c.signedAt)}{c.signedByName ? ` by ${c.signedByName}` : ""}</span> : null}
        {c.endReason ? <span className="text-destructive">{c.endReason}</span> : null}
        <Link href={`/schools/${c.school.id}`} className="text-primary hover:underline">
          School profile →
        </Link>
        {c.batch ? (
          <Link href={`/classes/${c.batch.id}`} className="text-primary hover:underline">
            Class {c.batch.code} →
          </Link>
        ) : null}
      </div>
      <div className="mb-6">
        <ContractActions contractId={c.id} status={c.status} today={today} canBill={canBill} canManage={canManage} />
      </div>

      <section className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        {[
          { label: "Term value", value: formatIDR(value), sub: c.pricingModel === "PER_STUDENT_MONTHLY" ? `at ${Math.max(active.length, c.minBilledStudents)} billed pupils` : `${c.installments} instalment(s)` },
          { label: "Invoiced / collected", value: formatIDR(invoiced), sub: `${formatIDR(collected)} collected` },
          { label: "Pupils", value: `${active.length} / ${c.maxStudents}`, sub: c.minBilledStudents ? `minimum billed ${c.minBilledStudents}` : "on the roster" },
          {
            label: "Sessions",
            value: `${done} / ${c.plannedSessions ?? sessions.length}`,
            sub: `attendance ${c.attendance.marked ? Math.round((c.attendance.present / c.attendance.marked) * 100) : 0}%${cancelled ? ` · ${cancelled} cancelled` : ""}`,
          },
        ].map((s) => (
          <Card key={s.label} className="gap-1 py-4">
            <CardContent className="grid gap-0.5">
              <span className="text-xs text-muted-foreground">{s.label}</span>
              <span className="text-xl font-semibold tabular-nums">{s.value}</span>
              <span className="text-xs text-muted-foreground">{s.sub}</span>
            </CardContent>
          </Card>
        ))}
      </section>

      <div className="grid gap-6 xl:grid-cols-[1fr_24rem]">
        <div className="grid content-start gap-6">
          <Card className="gap-3">
            <CardHeader>
              <CardTitle>Roster ({active.length})</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-3">
              {c.status === "ACTIVE" && canManage ? (
                <RosterImport contractId={c.id} today={today} free={Math.max(0, c.maxStudents - active.length)} />
              ) : c.status === "DRAFT" || c.status === "SENT" ? (
                <p className="text-sm text-muted-foreground">Activate the contract to add pupils.</p>
              ) : null}
              {enrollments.length ? (
                <table className="w-full text-sm">
                  <thead className="text-left text-xs text-muted-foreground">
                    <tr>
                      <th className="py-1 font-medium">Pupil</th>
                      <th className="py-1 font-medium">Class</th>
                      <th className="py-1 font-medium">Since</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {enrollments.map((e) => (
                      <tr key={e.id} className={`border-t ${e.status === "ACTIVE" ? "" : "opacity-60"}`}>
                        <td className="py-1.5">
                          <Link href={`/students/${e.student.id}`} className="hover:underline">
                            {e.student.fullName}
                          </Link>
                          <span className="ml-1 font-mono text-xs text-muted-foreground">{e.student.studentCode}</span>
                        </td>
                        <td className="py-1.5">{e.student.gradeLevel ?? "—"}</td>
                        <td className="py-1.5 tabular-nums">
                          {dateKeyOfDateColumn(e.startDate)}
                          {e.endDate && e.status !== "ACTIVE" ? ` → ${dateKeyOfDateColumn(e.endDate)}` : ""}
                        </td>
                        <td className="py-1.5 text-right">
                          {e.status === "ACTIVE" && canManage && c.status === "ACTIVE" ? <WithdrawButton enrollmentId={e.id} name={e.student.fullName} today={today} /> : e.status !== "ACTIVE" ? <span className="text-xs">{e.status.toLowerCase()}</span> : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : null}
            </CardContent>
          </Card>

          <Card className="gap-3">
            <CardHeader>
              <CardTitle>Invoices</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-2 text-sm">
              {c.invoices.length === 0 ? (
                <p className="text-muted-foreground">
                  {c.status === "ACTIVE"
                    ? "Nothing billed yet. Due periods are invoiced every morning, or press “Bill due periods”."
                    : "Invoices start once the contract is active."}
                </p>
              ) : null}
              {c.invoices.map((i) => (
                <Link key={i.id} href={`/schools/billing/${i.id}`} className="flex flex-wrap items-center justify-between gap-2 hover:underline">
                  <span>
                    <span className="font-mono text-xs">{i.number}</span> · {i.description}
                    <span className="block text-xs text-muted-foreground">
                      issued {dateKeyOfDateColumn(i.issueDate)} · due {dateKeyOfDateColumn(i.dueDate)}
                    </span>
                  </span>
                  <span className="flex items-center gap-2 tabular-nums">
                    {formatIDR(toRupiah(i.total))}
                    <Badge variant={SCHOOL_INVOICE_STATUS_TONE[i.status]}>{SCHOOL_INVOICE_STATUS_LABEL[i.status]}</Badge>
                  </span>
                </Link>
              ))}
              {plan.length ? (
                <div className="mt-2 border-t pt-2">
                  <p className="mb-1 text-xs font-medium text-muted-foreground">Instalment plan</p>
                  {plan.map((p) => (
                    <p key={p.periodKey} className="flex justify-between text-xs tabular-nums">
                      <span>
                        #{p.number} · issued {p.issueDate}
                      </span>
                      <span>
                        {formatIDR(p.amount)} {billedKeys.has(p.periodKey) ? "✓" : ""}
                      </span>
                    </p>
                  ))}
                </div>
              ) : null}
            </CardContent>
          </Card>
        </div>

        <div className="grid content-start gap-6">
          <Card className="gap-2">
            <CardHeader>
              <CardTitle>Terms</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-1 text-sm">
              <p>{PRICING_MODEL_LABEL[c.pricingModel]}</p>
              <p className="tabular-nums text-muted-foreground">
                {c.pricingModel === "PER_STUDENT_MONTHLY"
                  ? `${formatIDR(toRupiah(c.pricePerStudent))} per pupil per month${c.minBilledStudents ? `, minimum ${c.minBilledStudents} pupils` : ""}`
                  : `${formatIDR(toRupiah(c.flatFee))} for the term in ${c.installments} instalment(s)`}
              </p>
              <p className="text-muted-foreground">
                PPN {Number(c.taxPercent)}% · payment within {c.paymentTermDays} days
              </p>
              <p className="mt-2 font-medium">Weekly</p>
              {schedule.map((s, i) => (
                <p key={i} className="text-muted-foreground">
                  {DAY_LABEL[s.dayOfWeek]} {s.startTime}–{s.endTime}
                </p>
              ))}
              {c.location ? <p className="text-muted-foreground">at {c.location}</p> : null}
              {c.notes ? <p className="mt-2 whitespace-pre-line text-xs text-muted-foreground">{c.notes}</p> : null}
            </CardContent>
          </Card>
          <Card className="gap-2">
            <CardHeader>
              <CardTitle>Next sessions</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-1 text-sm">
              {upcoming.length === 0 ? <p className="text-muted-foreground">{c.batch ? "None scheduled." : "Created on activation."}</p> : null}
              {upcoming.map((s) => (
                <Link key={s.id} href={`/classes/${c.batch!.id}/sessions/${s.id}`} className="flex justify-between gap-2 hover:underline">
                  <span>
                    #{s.sessionNumber} · {formatDateTime(s.startsAt, tz, "en-GB")}
                  </span>
                  <span className="text-xs text-muted-foreground">{s.teacher.user.fullName}</span>
                </Link>
              ))}
            </CardContent>
          </Card>
          <Card className="gap-2">
            <CardHeader>
              <CardTitle>School contacts</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-1 text-sm">
              {c.school.contacts.length === 0 ? <p className="text-muted-foreground">Add a billing contact on the school profile.</p> : null}
              {c.school.contacts.map((k) => (
                <p key={k.fullName}>
                  {k.fullName}
                  {k.isBilling ? " (billing)" : ""}
                  <span className="block text-xs text-muted-foreground">{[k.position, k.phone, k.email].filter(Boolean).join(" · ")}</span>
                </p>
              ))}
            </CardContent>
          </Card>
        </div>
      </div>
    </>
  );
}
