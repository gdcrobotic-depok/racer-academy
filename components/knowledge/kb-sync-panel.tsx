"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Database, Globe, Loader2, MessageCircle, PenLine, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { startKbSyncAction, updateKbSettingsAction } from "@/lib/actions/knowledge.actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

type Source = "MANUAL" | "DATABASE" | "WEBSITE" | "WHATSAPP";

export interface KbSourceCard {
  source: Source;
  label: string;
  description: string;
  active: number;
  drafts: number;
  disabledReason?: string;
  lastRun: {
    status: string;
    startedAt: Date;
    finishedAt: Date | null;
    created: number;
    updated: number;
    archived: number;
    message: string | null;
  } | null;
}

const ICON: Record<Source, React.ComponentType<{ className?: string }>> = {
  MANUAL: PenLine,
  DATABASE: Database,
  WEBSITE: Globe,
  WHATSAPP: MessageCircle,
};

const when = (d: Date) =>
  new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Jakarta", dateStyle: "medium", timeStyle: "short" }).format(new Date(d));

/** The four sources: counts, last sync, a sync button each, and the nightly switches. */
export function KbSyncPanel({ cards, autoSync, autoMineWhatsapp }: { cards: KbSourceCard[]; autoSync: boolean; autoMineWhatsapp: boolean }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [starting, setStarting] = useState<Source | null>(null);
  const running = cards.some((c) => c.lastRun?.status === "RUNNING");

  // While a sync runs in the background, refresh the page every few seconds.
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => router.refresh(), 4000);
    return () => clearInterval(t);
  }, [running, router]);

  const sync = (source: Exclude<Source, "MANUAL">) => {
    if (source === "WHATSAPP" && !window.confirm("Let AI read recent WhatsApp chats and list common questions as drafts for review? This uses Claude tokens.")) return;
    setStarting(source);
    startTransition(async () => {
      const res = await startKbSyncAction({ source });
      setStarting(null);
      if (res.ok) {
        toast.success("Sync started.");
        router.refresh();
      } else toast.error(res.error.message);
    });
  };

  const [switches, setSwitches] = useState({ kbAutoSync: autoSync, kbAutoMineWhatsapp: autoMineWhatsapp });
  const saveSettings = (patch: Partial<typeof switches>) => {
    const next = { ...switches, ...patch };
    setSwitches(next);
    startTransition(async () => {
      const res = await updateKbSettingsAction(next);
      if (res.ok) toast.success("Saved.");
      else toast.error(res.error.message);
    });
  };

  return (
    <div className="grid gap-3">
      <div className="grid gap-3 sm:grid-cols-2">
        {cards.map((c) => {
          const Icon = ICON[c.source];
          const isRunning = c.lastRun?.status === "RUNNING" || starting === c.source;
          return (
            <Card key={c.source} className="gap-3 py-4">
              <CardHeader className="px-4">
                <CardTitle className="flex items-center gap-2 text-base">
                  <Icon className="size-4 text-muted-foreground" />
                  {c.label}
                </CardTitle>
                <p className="text-sm text-muted-foreground">{c.description}</p>
              </CardHeader>
              <CardContent className="grid gap-2 px-4 text-sm">
                <div className="flex flex-wrap gap-2">
                  <Badge variant="success">{c.active} active</Badge>
                  {c.drafts ? <Badge variant="warning">{c.drafts} to review</Badge> : null}
                </div>
                {c.source === "MANUAL" ? null : (
                  <>
                    <p className="text-xs text-muted-foreground">
                      {c.lastRun ? (
                        <>
                          Last sync {when(c.lastRun.startedAt)} ·{" "}
                          <span className={c.lastRun.status === "FAILED" ? "text-destructive" : undefined}>{c.lastRun.status.toLowerCase()}</span>
                          {c.lastRun.status === "SUCCESS"
                            ? ` · +${c.lastRun.created} new, ${c.lastRun.updated} updated${c.lastRun.archived ? `, ${c.lastRun.archived} archived` : ""}`
                            : ""}
                          {c.lastRun.message ? <span className="block">{c.lastRun.message}</span> : null}
                        </>
                      ) : (
                        "Never synced."
                      )}
                    </p>
                    <div>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={pending || isRunning || Boolean(c.disabledReason)}
                        title={c.disabledReason}
                        onClick={() => sync(c.source as Exclude<Source, "MANUAL">)}
                      >
                        {isRunning ? <Loader2 className="animate-spin" /> : <RefreshCw />}
                        {isRunning ? "Syncing…" : c.source === "WHATSAPP" ? "Find questions in chats" : "Sync now"}
                      </Button>
                    </div>
                  </>
                )}
              </CardContent>
            </Card>
          );
        })}
      </div>
      <div className="grid gap-2 rounded-md border p-3 text-sm">
        <label className="flex items-start gap-3">
          <input
            type="checkbox"
            className="mt-0.5 size-4"
            checked={switches.kbAutoSync}
            disabled={pending}
            onChange={(e) => saveSettings({ kbAutoSync: e.target.checked })}
          />
          <span>
            <span className="font-medium">Nightly sync</span>
            <span className="block text-muted-foreground">Refresh Racer Academy data and racerrobotic.id every night (02:30 WIB).</span>
          </span>
        </label>
        <label className="flex items-start gap-3">
          <input
            type="checkbox"
            className="mt-0.5 size-4"
            checked={switches.kbAutoMineWhatsapp}
            disabled={pending}
            onChange={(e) => saveSettings({ kbAutoMineWhatsapp: e.target.checked })}
          />
          <span>
            <span className="font-medium">Find questions in new WhatsApp chats every night</span>
            <span className="block text-muted-foreground">
              Uses Claude tokens. New questions only appear as drafts; nothing is used until you activate it.
            </span>
          </span>
        </label>
      </div>
    </div>
  );
}
