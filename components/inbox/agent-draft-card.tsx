"use client";

import { useState, useTransition } from "react";
import { Bot, CalendarCheck, Check, Loader2, ShieldAlert, X } from "lucide-react";
import { toast } from "sonner";
import { approveAgentDraftAction, rejectAgentDraftAction } from "@/lib/actions/inbox.actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils/cn";

export interface AgentDraft {
  id: string;
  status: "PENDING_APPROVAL" | "ESCALATED";
  role: string | null;
  draftBody: string | null;
  supervisorReason: string | null;
  riskLevel: string | null;
  error: string | null;
  pendingActions: { label: string }[];
  createdAt: string;
}

const ROLE_LABEL: Record<string, string> = { sales: "Sales", admin: "Admin", cs: "CS", crm: "CRM" };

/** The AI team's suggested reply for this chat: staff edit, send or dismiss it. */
export function AgentDraftCard({ draft }: { draft: AgentDraft }) {
  const [body, setBody] = useState(draft.draftBody ?? "");
  const [pending, startTransition] = useTransition();
  const escalated = draft.status === "ESCALATED";

  const approve = () =>
    startTransition(async () => {
      const res = await approveAgentDraftAction({ runId: draft.id, body });
      if (!res.ok) {
        toast.error(res.error.fieldErrors?.body?.[0] ?? res.error.message);
        return;
      }
      toast.success(res.data.actions.length ? `Sent. ${res.data.actions.join("; ")}` : "Sent.");
    });

  const reject = () =>
    startTransition(async () => {
      const res = await rejectAgentDraftAction({ runId: draft.id });
      if (!res.ok) toast.error(res.error.message);
    });

  return (
    <section
      aria-label="AI draft reply"
      className={cn("grid gap-2 border-t p-3", escalated ? "bg-destructive/5" : "bg-accent/40")}
    >
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="flex items-center gap-1 font-medium">
          {escalated ? <ShieldAlert className="size-4 text-destructive" /> : <Bot className="size-4" />}
          {escalated ? "Escalated to staff" : "AI draft, waiting for approval"}
        </span>
        {draft.role ? <Badge variant="secondary">{ROLE_LABEL[draft.role] ?? draft.role}</Badge> : null}
        {draft.riskLevel ? (
          <Badge variant={draft.riskLevel === "low" ? "secondary" : "destructive"}>risk {draft.riskLevel}</Badge>
        ) : null}
      </div>
      {draft.supervisorReason ? <p className="text-xs text-muted-foreground">Supervisor: {draft.supervisorReason}</p> : null}
      {draft.pendingActions.map((a) => (
        <p key={a.label} className="flex items-center gap-1 text-xs font-medium">
          <CalendarCheck className="size-3.5" /> On send: book free trial {a.label}
        </p>
      ))}
      {draft.error ? <p className="rounded bg-destructive/90 px-2 py-1 text-xs text-white">{draft.error}</p> : null}
      <Textarea
        value={body}
        onChange={(e) => setBody(e.target.value)}
        rows={4}
        maxLength={4000}
        aria-label="AI draft reply (editable)"
        className="bg-background"
      />
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" size="sm" onClick={reject} disabled={pending}>
          <X /> Dismiss
        </Button>
        <Button type="button" size="sm" onClick={approve} disabled={pending || !body.trim()}>
          {pending ? <Loader2 className="animate-spin" /> : <Check />} Approve &amp; send
        </Button>
      </div>
    </section>
  );
}
