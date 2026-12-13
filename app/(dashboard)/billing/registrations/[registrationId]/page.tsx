import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ExternalLink, FileText } from "lucide-react";
import { z } from "zod";
import { requirePagePermission } from "@/lib/auth/guards";
import { hasPermission } from "@/lib/auth/permissions";
import { prisma } from "@/lib/db/prisma";
import { env } from "@/lib/env";
import { INVOICE_STATUS_LABEL, type InvoiceStatusValue } from "@/lib/constants/billing";
import { PROOF_STATUS_LABEL, REGISTRATION_STATUS_LABEL, REGISTRATION_STATUS_VARIANT } from "@/lib/constants/registration";
import { outstandingOf } from "@/lib/services/billing/invoice-math";
import { getRegistrationDetail } from "@/lib/services/registration/registration.service";
import { formatDateTime, formatShortDate } from "@/lib/utils/dates";
import { formatIDR, toRupiah } from "@/lib/utils/money";
import { whatsappLink } from "@/lib/utils/phone";
import { CancelRegistrationCard, ProofReviewButtons } from "@/components/registration/registration-admin";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export const metadata = { title: "Registration" };

export default async function RegistrationDetailPage({ params }: { params: Promise<{ registrationId: string }> }) {
  const user = await requirePagePermission("billing:read");
  const { registrationId } = await params;
  if (!z.uuid().safeParse(registrationId).success) notFound();

  const reg = await getRegistrationDetail(prisma, registrationId);
  if (!reg || !hasPermission(user.roles, "billing:read", reg.branchId)) notFound();

  const tz = reg.branch.timezone;
  const canWrite = hasPermission(user.roles, "billing:write", reg.branchId);
  const balance = outstandingOf(reg.invoice);
  const open = reg.status === "PENDING_PAYMENT" || reg.status === "WAITING_VERIFICATION";

  return (
    <>
      <Link href="/billing/registrations" className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Registrations
      </Link>
      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-bold tracking-tight">{reg.childName}</h1>
            <Badge variant={REGISTRATION_STATUS_VARIANT[reg.status]}>{REGISTRATION_STATUS_LABEL[reg.status]}</Badge>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            {reg.branch.name} · registered {formatDateTime(reg.createdAt, tz, "en-GB")}
            {reg.paidAt ? ` · paid ${formatDateTime(reg.paidAt, tz, "en-GB")}` : ""}
          </p>
          {reg.cancelledAt ? (
            <p className="mt-1 text-sm text-destructive">
              Cancelled {formatDateTime(reg.cancelledAt, tz, "en-GB")}
              {reg.cancelledBy ? ` by ${reg.cancelledBy.fullName}` : ""}: {reg.cancelReason}
            </p>
          ) : null}
        </div>
        <Button asChild variant="outline" size="sm">
          <a href={`/daftar/${reg.publicToken}`} target="_blank" rel="noopener noreferrer">
            <ExternalLink /> Parent&apos;s page
          </a>
        </Button>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1.6fr_1fr]">
        <div className="grid content-start gap-6">
          <Card>
            <CardHeader>
              <CardTitle>Transfer proofs</CardTitle>
            </CardHeader>
            <CardContent>
              {reg.proofs.length === 0 ? (
                <p className="text-sm text-muted-foreground">No transfer proof uploaded. The parent may also pay online.</p>
              ) : null}
              <ul className="divide-y text-sm">
                {reg.proofs.map((p) => (
                  <li key={p.id} className="grid gap-2 py-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="font-medium tabular-nums">
                          {formatIDR(toRupiah(p.amount))} · {p.bankName} a.n. {p.payerName}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Transferred {formatShortDate(p.transferredOn, "UTC", "en-GB")} · uploaded {formatDateTime(p.createdAt, tz, "en-GB")}
                          {p.reviewedAt ? ` · reviewed ${formatDateTime(p.reviewedAt, tz, "en-GB")}` : ""}
                          {p.reviewedBy ? ` by ${p.reviewedBy.fullName}` : ""}
                        </p>
                        {p.rejectReason ? <p className="text-xs text-destructive">{p.rejectReason}</p> : null}
                      </div>
                      <Badge variant={p.status === "APPROVED" ? "success" : p.status === "REJECTED" ? "secondary" : "info"}>
                        {PROOF_STATUS_LABEL[p.status]}
                      </Badge>
                    </div>
                    <Button asChild variant="outline" size="sm" className="justify-self-start">
                      <a href={`/api/registrations/proofs/${p.id}`} target="_blank" rel="noopener noreferrer">
                        <FileText /> View proof ({p.mimeType === "application/pdf" ? "PDF" : "image"})
                      </a>
                    </Button>
                    {p.status === "PENDING" && canWrite && open ? <ProofReviewButtons proofId={p.id} /> : null}
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Registration</CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="grid grid-cols-[9rem_1fr] gap-x-3 gap-y-2 text-sm">
                <dt className="text-muted-foreground">Parent</dt>
                <dd>
                  <Link href={`/parents/${reg.guardian.id}`} className="hover:underline">
                    {reg.parentName}
                  </Link>{" "}
                  ·{" "}
                  <a href={whatsappLink(reg.parentPhone)} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">
                    {reg.parentPhone}
                  </a>
                  {reg.parentEmail ? ` · ${reg.parentEmail}` : ""}
                </dd>
                <dt className="text-muted-foreground">Child</dt>
                <dd>
                  <Link href={`/students/${reg.student.id}`} className="hover:underline">
                    {reg.student.fullName} ({reg.student.studentCode})
                  </Link>{" "}
                  · {reg.childAge} th · student {reg.student.status.toLowerCase()}
                </dd>
                <dt className="text-muted-foreground">Class</dt>
                <dd>
                  <Link href={`/classes/${reg.batch.id}`} className="hover:underline">
                    {reg.batch.course.name} — {reg.batch.code}
                  </Link>
                </dd>
                <dt className="text-muted-foreground">Plan</dt>
                <dd>{reg.plan.name}</dd>
                {reg.utmSource || reg.utmCampaign ? (
                  <>
                    <dt className="text-muted-foreground">Source</dt>
                    <dd>{[reg.utmSource, reg.utmCampaign].filter(Boolean).join(" · ")}</dd>
                  </>
                ) : null}
              </dl>
            </CardContent>
          </Card>
        </div>

        <div className="grid content-start gap-6">
          <Card>
            <CardHeader>
              <CardTitle>First invoice</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-2 text-sm">
              <Link href={`/billing/invoices/${reg.invoice.id}`} className="font-medium hover:underline">
                {reg.invoice.number}
              </Link>
              <p>
                {INVOICE_STATUS_LABEL[reg.invoice.status as InvoiceStatusValue]} · total {formatIDR(toRupiah(reg.invoice.total))} · balance{" "}
                {formatIDR(balance)}
              </p>
              <p className="text-muted-foreground">Due {formatShortDate(reg.invoice.dueDate, "UTC", "en-GB")}</p>
              <p className="break-all text-xs text-muted-foreground">{`${env.APP_URL}/daftar/${reg.publicToken}`}</p>
            </CardContent>
          </Card>
          {open && canWrite ? <CancelRegistrationCard registrationId={reg.id} /> : null}
        </div>
      </div>
    </>
  );
}
