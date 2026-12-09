import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { requirePagePermission } from "@/lib/auth/guards";
import { withRLS } from "@/lib/db/with-rls";
import { allowedVariables, EVENT_LABEL } from "@/lib/services/notifications/template-catalog";
import { getTemplate } from "@/lib/services/settings/template-admin.service";
import { TemplateEditor } from "@/components/settings/template-editor";
import { PageHeader } from "@/components/layout/page-header";

export const metadata = { title: "Edit template" };

export default async function TemplateEditPage({ params }: { params: Promise<{ event: string; channel: string }> }) {
  const user = await requirePagePermission("settings:manage");
  const { event, channel } = await params;
  if (!/^[A-Z0-9_]{3,40}$/.test(event) || (channel !== "WHATSAPP" && channel !== "EMAIL")) notFound();

  const template = await withRLS(user, (tx) => getTemplate(tx, { event, channel, locale: "id" }));
  if (!template) notFound();

  const current = template.current ?? {
    subject: template.default.subject ?? null,
    body: template.default.body,
    providerTemplateName: template.default.providerTemplateName ?? null,
    isActive: true,
  };

  return (
    <>
      <Link href="/inbox/templates"className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Templates
      </Link>
      <PageHeader
        title={`${EVENT_LABEL[template.default.event] ?? event} · ${channel === "WHATSAPP" ? "WhatsApp" : "Email"}`}
        description={template.current ? "Customised — the built-in default is not used." : "Using the built-in default."}
      />
      <TemplateEditor
        event={event}
        channel={channel}
        variables={allowedVariables(event)}
        customised={Boolean(template.current)}
        defaults={{
          subject: template.default.subject ?? "",
          body: template.default.body,
          providerTemplateName: template.default.providerTemplateName ?? "",
        }}
        initial={{
          subject: current.subject ?? "",
          body: current.body,
          providerTemplateName: current.providerTemplateName ?? "",
          isActive: current.isActive,
        }}
      />
    </>
  );
}
