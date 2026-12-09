import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, MessageCircle } from "lucide-react";
import { z } from "zod";
import { requirePagePermission } from "@/lib/auth/guards";
import { hasPermission } from "@/lib/auth/permissions";
import { withRLS } from "@/lib/db/with-rls";
import { GUARDIAN_RELATIONSHIP_LABEL } from "@/lib/constants/operations";
import { getGuardianDetail } from "@/lib/services/people/people-admin.service";
import { InviteGuardianButton } from "@/components/students/invite-guardian-button";
import { GuardianForm } from "@/components/people/guardian-form";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export const metadata = { title: "Parent" };

export default async function ParentPage({ params }: { params: Promise<{ guardianId: string }> }) {
  const user = await requirePagePermission("students:read");
  const guardianId = z.uuid().safeParse((await params).guardianId).data;
  if (!guardianId) notFound();

  const g = await withRLS(user, (tx) => getGuardianDetail(tx, guardianId));
  if (!g) notFound();
  const canEdit = hasPermission(user.roles, "students:write", g.branchId);

  return (
    <>
      <Link href="/parents" className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Parents
      </Link>
      <PageHeader
        title={g.fullName}
        description={`${g.branch.name} · ${g.phone}${g.email ? ` · ${g.email}` : ""}`}
        actions={
          hasPermission(user.roles, "inbox:access", g.branchId) ? (
            <Button asChild variant="outline">
              <Link href={`/inbox?${new URLSearchParams({ phone: g.phone })}`}>
                <MessageCircle /> WhatsApp chat
              </Link>
            </Button>
          ) : null
        }
      />
      <div className="grid max-w-3xl gap-6">
        <Card>
          <CardHeader>
            <CardTitle>Children</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-2">
            {g.students.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Not linked to a student yet. Open the student&apos;s page → <b>Edit student &amp; parents</b> → <b>Link another parent</b>, or{" "}
                <Link href="/students/new" className="text-primary hover:underline">
                  register a new student
                </Link>
                .
              </p>
            ) : (
              <ul className="grid gap-2">
                {g.students.map((s) => (
                  <li key={s.student.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2 text-sm">
                    <span>
                      <Link href={`/students/${s.student.id}`} className="font-medium hover:underline">
                        {s.student.fullName}
                      </Link>
                      <span className="ml-2 font-mono text-xs text-muted-foreground">{s.student.studentCode}</span>
                    </span>
                    <span className="flex flex-wrap items-center gap-1">
                      <span className="text-muted-foreground">
                        {GUARDIAN_RELATIONSHIP_LABEL[s.relationship as keyof typeof GUARDIAN_RELATIONSHIP_LABEL] ?? s.relationship}
                      </span>
                      {s.isPrimary ? <Badge>Primary</Badge> : null}
                      {s.isBillingContact ? <Badge variant="outline">Billing</Badge> : null}
                      {s.student.status !== "ACTIVE" ? (
                        <Badge variant="outline" className="capitalize">
                          {s.student.status.toLowerCase()}
                        </Badge>
                      ) : null}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Parent portal</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-wrap items-center justify-between gap-2 text-sm">
            {g.userId ? (
              <p>
                <Badge variant="success">Active</Badge> <span className="ml-1 text-muted-foreground">Signs in with {g.email}</span>
              </p>
            ) : (
              <>
                <p className="text-muted-foreground">
                  {g.email ? "Not invited yet." : "Add an email address to invite this parent to the portal."}
                </p>
                {canEdit && g.email ? <InviteGuardianButton guardianId={g.id} /> : null}
              </>
            )}
          </CardContent>
        </Card>

        {canEdit ? (
          <GuardianForm
            branches={[]}
            hasPortal={Boolean(g.userId)}
            guardian={{
              guardianId: g.id,
              branchId: g.branchId,
              fullName: g.fullName,
              phone: g.phone,
              email: g.email ?? "",
              address: g.address ?? "",
              whatsappOptIn: g.whatsappOptIn,
              emailOptIn: g.emailOptIn,
            }}
          />
        ) : null}
      </div>
    </>
  );
}
