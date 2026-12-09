import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Mail, MessageCircle, UserCheck } from "lucide-react";
import { z } from "zod";
import { requirePagePermission } from "@/lib/auth/guards";
import { hasPermission } from "@/lib/auth/permissions";
import { withRLS } from "@/lib/db/with-rls";
import { ACTIVE_TRIAL_STATUSES, LEAD_ACTIVITY_LABEL, LEAD_STATUS_LABEL } from "@/lib/constants/crm";
import { getLeadDetail } from "@/lib/services/crm/lead.service";
import { listAvailableSlots } from "@/lib/services/crm/trial-scheduling.service";
import { formatDateTime, formatTime } from "@/lib/utils/dates";
import { whatsappLink } from "@/lib/utils/phone";
import { LeadNoteForm } from "@/components/crm/lead-note-form";
import { LeadStatusBadge, TrialBookingStatusBadge } from "@/components/crm/lead-status-badge";
import { LeadStatusControl } from "@/components/crm/lead-status-control";
import { StaffBookTrial, type SlotOption } from "@/components/crm/staff-book-trial";
import { TrialBookingActions } from "@/components/crm/trial-booking-actions";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export const metadata = { title: "Lead" };

export default async function LeadDetailPage({ params }: { params: Promise<{ leadId: string }> }) {
  const user = await requirePagePermission("crm:read");
  const { leadId } = await params;
  if (!z.uuid().safeParse(leadId).success) notFound();

  const data = await withRLS(user, async (tx) => {
    const lead = await getLeadDetail(tx, leadId);
    if (!lead) return null;
    const [slots, courses] = await Promise.all([
      listAvailableSlots(tx, { branchId: lead.branchId, minLeadMinutes: 0, days: 30 }),
      tx.course.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    ]);
    return { lead, slots, courses };
  });
  if (!data) notFound();

  const { lead, slots, courses } = data;
  const tz = lead.branch.timezone;
  const canWrite = hasPermission(user.roles, "crm:write", lead.branchId);
  const canRecordOutcome = hasPermission(user.roles, "trial:outcome", lead.branchId);
  const activeBooking = lead.trialBookings.find((b) =>
    (ACTIVE_TRIAL_STATUSES as readonly string[]).includes(b.status),
  );

  const slotOptions: SlotOption[] = slots.map((s) => ({
    id: s.id,
    label: `${formatDateTime(s.startsAt, tz)}–${formatTime(s.endsAt, tz)} · ${s.courseName ?? "Any course"} · ${s.seatsLeft} left`,
  }));

  return (
    <>
      <Link href="/crm/leads" className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Leads
      </Link>

      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-bold tracking-tight">{lead.childName}</h1>
            <LeadStatusBadge status={lead.status} />
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            {lead.childAge} years · {lead.branch.name} · interested in {lead.preferredCourse?.name ?? "not sure yet"}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline" size="sm">
            <a href={whatsappLink(lead.parentPhone, `Halo ${lead.parentName}, `)} target="_blank" rel="noopener noreferrer">
              <MessageCircle /> WhatsApp
            </a>
          </Button>
          {lead.parentEmail ? (
            <Button asChild variant="outline" size="sm">
              <a href={`mailto:${lead.parentEmail}`}>
                <Mail /> Email
              </a>
            </Button>
          ) : null}
          {canWrite && lead.status === "ATTENDED" && hasPermission(user.roles, "students:write", lead.branchId) ? (
            <Button asChild size="sm">
              <Link href={`/crm/leads/${lead.id}/convert`}>
                <UserCheck /> Enrol as student
              </Link>
            </Button>
          ) : null}
          {lead.status === "CONVERTED" && lead.convertedStudentId ? (
            <Button asChild size="sm" variant="outline">
              <Link href={`/students/${lead.convertedStudentId}`}>
                <UserCheck /> Open student
              </Link>
            </Button>
          ) : null}
          {canWrite ? <LeadStatusControl leadId={lead.id} status={lead.status} /> : null}
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_1.4fr]">
        <div className="grid content-start gap-6">
          <Card>
            <CardHeader>
              <CardTitle>Contact</CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="grid grid-cols-[8rem_1fr] gap-x-4 gap-y-2 text-sm">
                <dt className="text-muted-foreground">Parent</dt>
                <dd>{lead.parentName}</dd>
                <dt className="text-muted-foreground">WhatsApp</dt>
                <dd>{lead.parentPhone}</dd>
                <dt className="text-muted-foreground">Email</dt>
                <dd>{lead.parentEmail ?? "—"}</dd>
                <dt className="text-muted-foreground">Source</dt>
                <dd className="capitalize">
                  {lead.source.replaceAll("_", " ").toLowerCase()}
                  {lead.utmCampaign ? ` · ${lead.utmCampaign}` : ""}
                </dd>
                <dt className="text-muted-foreground">Owner</dt>
                <dd>{lead.assignedTo?.fullName ?? "Unassigned"}</dd>
                <dt className="text-muted-foreground">Created</dt>
                <dd>{formatDateTime(lead.createdAt, tz)}</dd>
                <dt className="text-muted-foreground">Consent</dt>
                <dd>{formatDateTime(lead.consentAt, tz)}</dd>
                {lead.droppedReason ? (
                  <>
                    <dt className="text-muted-foreground">Drop reason</dt>
                    <dd>{lead.droppedReason}</dd>
                  </>
                ) : null}
              </dl>
            </CardContent>
          </Card>

          <Card id="book-trial">
            <CardHeader>
              <CardTitle>Free trial</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-4">
              {lead.trialBookings.length === 0 ? (
                <p className="text-sm text-muted-foreground">No trial booked yet.</p>
              ) : (
                <ul className="grid gap-3">
                  {lead.trialBookings.map((b) => (
                    <li key={b.id} className="grid gap-2 rounded-lg border p-3 text-sm">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium">{formatDateTime(b.slot.startsAt, tz)}</span>
                        <TrialBookingStatusBadge status={b.status} />
                      </div>
                      <p className="text-muted-foreground">
                        {b.slot.course?.name ?? "Any course"} · {b.slot.room.name} · {b.slot.teacher.user.fullName}
                        {b.kit ? ` · kit ${b.kit.serialNumber}` : ""}
                      </p>
                      {b.teacherFeedback ? <p>“{b.teacherFeedback}”</p> : null}
                      {b.recommendedCourse ? (
                        <p className="text-muted-foreground">Recommended: {b.recommendedCourse.name}</p>
                      ) : null}
                      {b.cancelReason ? <p className="text-muted-foreground">Reason: {b.cancelReason}</p> : null}
                      {b.id === activeBooking?.id && (canWrite || canRecordOutcome) ? (
                        <TrialBookingActions
                          bookingId={b.id}
                          canManage={canWrite}
                          canRecordOutcome={canRecordOutcome}
                          slots={slotOptions}
                          courses={courses}
                        />
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
              {canWrite && !activeBooking && (lead.status === "NEW" || lead.status === "ATTENDED") ? (
                <StaffBookTrial leadId={lead.id} slots={slotOptions} />
              ) : null}
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Activity</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-6">
            {canWrite ? <LeadNoteForm leadId={lead.id} /> : null}
            <ol className="relative grid gap-5 border-l pl-5">
              {lead.activities.map((a) => (
                <li key={a.id} className="relative text-sm">
                  <span className="absolute top-1.5 -left-[1.6rem] size-2.5 rounded-full border-2 border-background bg-primary" />
                  <p className="font-medium">
                    {LEAD_ACTIVITY_LABEL[a.type] ?? a.type}
                    {a.toStatus ? (
                      <span className="font-normal text-muted-foreground">
                        {" "}
                        → {LEAD_STATUS_LABEL[a.toStatus]}
                      </span>
                    ) : null}
                  </p>
                  {a.content ? <p className="mt-0.5 whitespace-pre-line">{a.content}</p> : null}
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {a.actor?.fullName ?? "System"} · {formatDateTime(a.createdAt, tz)}
                  </p>
                </li>
              ))}
            </ol>
          </CardContent>
        </Card>
      </div>
    </>
  );
}
