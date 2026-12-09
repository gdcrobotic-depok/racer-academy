import Link from "next/link";
import { requirePagePermission } from "@/lib/auth/guards";
import { withRLS } from "@/lib/db/with-rls";
import { env } from "@/lib/env";
import { DEFAULT_AGENT_MODEL } from "@/lib/services/whatsapp/agent/runner";
import { formatContactId } from "@/lib/services/whatsapp/wa-engine-protocol";
import { formatDateTime } from "@/lib/utils/dates";
import { PageHeader } from "@/components/layout/page-header";
import { WaAgentSettingsForm } from "@/components/settings/wa-agent-settings-form";
import { WaKnowledgeEditor } from "@/components/settings/wa-knowledge-editor";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export const metadata = { title: "WhatsApp AI agent" };

const STATUS_VARIANT: Record<string, "secondary" | "success" | "warning" | "destructive" | "info" | "outline"> = {
  PENDING_APPROVAL: "info",
  AUTO_SENT: "success",
  APPROVED_SENT: "success",
  REJECTED: "outline",
  ESCALATED: "destructive",
  NO_REPLY: "secondary",
  SUPERSEDED: "secondary",
  FAILED: "destructive",
};

export default async function WhatsAppAgentSettingsPage() {
  const user = await requirePagePermission("settings:manage");
  const { settings, entries, branches, runs } = await withRLS(user, async (tx) => ({
    settings: await tx.waAgentSettings.findUnique({ where: { id: 1 } }),
    entries: await tx.waKnowledge.findMany({
      orderBy: [{ isActive: "desc" }, { title: "asc" }],
      select: { id: true, title: true, content: true, branchId: true, isActive: true },
    }),
    branches: await tx.branch.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    runs: await tx.waAgentRun.findMany({
      orderBy: { createdAt: "desc" },
      take: 40,
      select: {
        id: true,
        createdAt: true,
        contactPhone: true,
        role: true,
        status: true,
        supervisorDecision: true,
        riskLevel: true,
        supervisorReason: true,
        error: true,
        inputTokens: true,
        outputTokens: true,
      },
    }),
  }));

  const missing = [
    !env.ANTHROPIC_API_KEY && "ANTHROPIC_API_KEY",
    !env.WA_ENGINE_MCP_URL && "WA_ENGINE_MCP_URL",
  ].filter(Boolean);

  return (
    <>
      <PageHeader
        title="WhatsApp AI agent"
        description="A Supervisor routes each new WhatsApp message to a Sales, Admin, CS or CRM agent, reviews the draft, and decides whether it can go out on its own or needs approval in Chats."
      />
      <div className="grid max-w-4xl gap-4">
        <Card>
          <CardHeader>
            <CardTitle>Switches</CardTitle>
            <CardDescription>
              Model {env.WA_AGENT_MODEL ?? DEFAULT_AGENT_MODEL} · runs every 2 minutes · drafts show in the{" "}
              <Link href="/inbox" className="underline">
                Chats
              </Link>
              {env.NOTIFICATION_DRIVER === "log" ? " · log mode: approved replies are written to the server log, not sent" : ""}
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4">
            {missing.length ? (
              <p className="rounded-md bg-warning/15 px-3 py-2 text-sm">
                Not configured on the server: {missing.join(", ")}. The agent stays idle until these are set in .env.
              </p>
            ) : null}
            <WaAgentSettingsForm
              enabled={settings?.enabled ?? false}
              autopilot={settings?.autopilot ?? false}
              extraInstructions={settings?.extraInstructions ?? null}
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>FAQ / knowledge</CardTitle>
            <CardDescription>
              What the agents may tell parents. They also read racerrobotic.id, class and invoice data of the person they talk
              to, and how staff answered similar questions before.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <WaKnowledgeEditor entries={entries} branches={branches} />
          </CardContent>
        </Card>

        <Card className="py-0">
          <CardHeader className="pt-6">
            <CardTitle>Recent agent runs</CardTitle>
          </CardHeader>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>When</TableHead>
                <TableHead>Chat</TableHead>
                <TableHead>Agent</TableHead>
                <TableHead>Result</TableHead>
                <TableHead>Why</TableHead>
                <TableHead className="text-right">Tokens</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {runs.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="text-center text-muted-foreground">
                    No runs yet.
                  </TableCell>
                </TableRow>
              ) : (
                runs.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className="whitespace-nowrap">{formatDateTime(r.createdAt, "Asia/Jakarta")}</TableCell>
                    <TableCell>
                      <Link href={`/inbox?${new URLSearchParams({ phone: r.contactPhone })}`} className="hover:underline">
                        {formatContactId(r.contactPhone)}
                      </Link>
                    </TableCell>
                    <TableCell className="uppercase">{r.role ?? "–"}</TableCell>
                    <TableCell>
                      <Badge variant={STATUS_VARIANT[r.status] ?? "outline"}>{r.status.replace("_", " ").toLowerCase()}</Badge>
                      {r.riskLevel ? <span className="ml-1 text-xs text-muted-foreground">risk {r.riskLevel}</span> : null}
                    </TableCell>
                    <TableCell className="max-w-sm text-xs text-muted-foreground">{(r.error ?? r.supervisorReason ?? "").slice(0, 240)}</TableCell>
                    <TableCell className="text-right text-xs tabular-nums">{(r.inputTokens + r.outputTokens).toLocaleString("id-ID")}</TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </Card>
      </div>
    </>
  );
}
