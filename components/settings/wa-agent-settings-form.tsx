"use client";

import { useState, useTransition } from "react";
import { Loader2, Save } from "lucide-react";
import { toast } from "sonner";
import { updateAgentSettingsAction } from "@/lib/actions/wa-agent.actions";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

export function WaAgentSettingsForm(props: { enabled: boolean; autopilot: boolean; extraInstructions: string | null }) {
  const [enabled, setEnabled] = useState(props.enabled);
  const [autopilot, setAutopilot] = useState(props.autopilot);
  const [extra, setExtra] = useState(props.extraInstructions ?? "");
  const [pending, startTransition] = useTransition();

  const save = () => {
    if (autopilot && !props.autopilot) {
      const ok = window.confirm(
        "Autopilot sends replies the Supervisor marks as safe WITHOUT staff approval, to parents and prospects. Turn it on?",
      );
      if (!ok) return;
    }
    startTransition(async () => {
      const res = await updateAgentSettingsAction({ enabled, autopilot, extraInstructions: extra });
      if (res.ok) toast.success("Saved.");
      else toast.error(res.error.fieldErrors?.extraInstructions?.[0] ?? res.error.message);
    });
  };

  return (
    <div className="grid gap-4">
      <label className="flex items-start gap-3">
        <input type="checkbox" className="mt-1 size-4" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
        <span>
          <span className="font-medium">Agent on</span>
          <span className="block text-sm text-muted-foreground">
            The AI team reads new WhatsApp messages and drafts replies in the Inbox. Drafts wait for a staff member to approve.
          </span>
        </span>
      </label>
      <label className="flex items-start gap-3">
        <input
          type="checkbox"
          className="mt-1 size-4"
          checked={autopilot}
          disabled={!enabled}
          onChange={(e) => setAutopilot(e.target.checked)}
        />
        <span>
          <span className="font-medium">Autopilot</span>
          <span className="block text-sm text-muted-foreground">
            Replies the Supervisor rates as routine and low-risk are sent right away. Bookings, prices it is unsure of,
            complaints, links outside racerrobotic.id and anything risky still wait for approval.
          </span>
        </span>
      </label>
      <div className="grid gap-1.5">
        <Label htmlFor="extra">House rules for the agents</Label>
        <Textarea
          id="extra"
          rows={5}
          maxLength={4000}
          value={extra}
          onChange={(e) => setExtra(e.target.value)}
          placeholder="e.g. Always offer the Saturday trial first. Do not mention competitor names. Office hours 09:00–17:00."
        />
      </div>
      <div>
        <Button type="button" onClick={save} disabled={pending}>
          {pending ? <Loader2 className="animate-spin" /> : <Save />} Save
        </Button>
      </div>
    </div>
  );
}
