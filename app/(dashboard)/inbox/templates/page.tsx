import Link from "next/link";
import { Mail, MessageCircle } from "lucide-react";
import { requirePagePermission } from "@/lib/auth/guards";
import { withRLS } from "@/lib/db/with-rls";
import { EVENT_LABEL } from "@/lib/services/notifications/template-catalog";
import { listTemplates } from "@/lib/services/settings/template-admin.service";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export const metadata = { title: "Message templates" };

export default async function TemplatesPage() {
  const user = await requirePagePermission("settings:manage");
  const templates = await withRLS(user, (tx) => listTemplates(tx));

  return (
    <>
      <PageHeader
        title="Message templates"
        description="WhatsApp and email texts sent automatically. Unedited templates use the built-in default."
      />
      <Card className="max-w-3xl py-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Message</TableHead>
              <TableHead>Channel</TableHead>
              <TableHead>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {templates.map((t) => (
              <TableRow key={`${t.event}:${t.channel}:${t.locale}`}>
                <TableCell>
                  <Link href={`/inbox/templates/${t.event}/${t.channel}`} className="font-medium hover:underline">
                    {EVENT_LABEL[t.event] ?? t.event}
                  </Link>
                </TableCell>
                <TableCell>
                  <span className="flex items-center gap-1.5 text-sm">
                    {t.channel === "WHATSAPP" ? <MessageCircle className="size-4" /> : <Mail className="size-4" />}
                    {t.channel === "WHATSAPP" ? "WhatsApp" : "Email"}
                  </span>
                </TableCell>
                <TableCell>
                  {t.customised && !t.isActive ? (
                    <Badge variant="outline">Override off (default in use)</Badge>
                  ) : t.customised ? (
                    <Badge variant="info">Customised</Badge>
                  ) : (
                    <Badge variant="secondary">Default</Badge>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
    </>
  );
}
