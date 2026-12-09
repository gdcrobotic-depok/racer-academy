"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CalendarClock, GripVertical } from "lucide-react";
import { toast } from "sonner";
import { changeLeadStatusAction } from "@/lib/actions/lead.actions";
import { LEAD_STATUS_LABEL, LEAD_STATUSES, type LeadStatusValue } from "@/lib/constants/crm";
import { isManualTransition, manualTransitionHint } from "@/lib/services/crm/lead-state";
import { cn } from "@/lib/utils/cn";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";

export interface PipelineCard {
  id: string;
  childName: string;
  childAge: number;
  parentName: string;
  branchCode: string;
  courseName: string | null;
  trialAt: string | null;
}

export interface PipelineColumn {
  status: LeadStatusValue;
  total: number;
  leads: PipelineCard[];
}

const COLUMN_ACCENT: Record<LeadStatusValue, string> = {
  NEW: "bg-info",
  TRIAL_BOOKED: "bg-warning",
  ATTENDED: "bg-primary",
  CONVERTED: "bg-success",
  DROPPED: "bg-muted-foreground",
};

const trialFmt = new Intl.DateTimeFormat("en-GB", {
  weekday: "short",
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Asia/Jakarta",
});

interface Move {
  leadId: string;
  from: LeadStatusValue;
  to: LeadStatusValue;
}

export function PipelineBoard({ columns: initial, canWrite }: { columns: PipelineColumn[]; canWrite: boolean }) {
  const router = useRouter();
  const [columns, setColumns] = useState(initial);
  const [dragOver, setDragOver] = useState<LeadStatusValue | null>(null);
  const [pendingDrop, setPendingDrop] = useState<Move | null>(null);
  const [reason, setReason] = useState("");
  const [, startTransition] = useTransition();
  const dialogRef = useRef<HTMLDialogElement>(null);

  // Server data wins after every revalidation.
  useEffect(() => setColumns(initial), [initial]);

  useEffect(() => {
    if (pendingDrop) dialogRef.current?.showModal();
    else dialogRef.current?.close();
  }, [pendingDrop]);

  const moveLocally = (leadId: string, from: LeadStatusValue, to: LeadStatusValue) =>
    setColumns((cols) => {
      const card = cols.find((c) => c.status === from)?.leads.find((l) => l.id === leadId);
      if (!card) return cols;
      return cols.map((c) =>
        c.status === from
          ? { ...c, total: c.total - 1, leads: c.leads.filter((l) => l.id !== leadId) }
          : c.status === to
            ? { ...c, total: c.total + 1, leads: [card, ...c.leads] }
            : c,
      );
    });

  const commit = (move: Move, why?: string) => {
    moveLocally(move.leadId, move.from, move.to); // optimistic
    startTransition(async () => {
      const result = await changeLeadStatusAction({ leadId: move.leadId, toStatus: move.to, reason: why });
      if (!result.ok) {
        moveLocally(move.leadId, move.to, move.from); // roll back
        toast.error(result.error.fieldErrors?.reason?.[0] ?? result.error.message);
      }
    });
  };

  const requestMove = (leadId: string, from: LeadStatusValue, to: LeadStatusValue) => {
    if (from === to) return;
    if (!isManualTransition(from, to)) {
      const hint = manualTransitionHint(to);
      if (hint && to === "CONVERTED" && from === "ATTENDED") {
        toast.info(hint, { action: { label: "Enrol now", onClick: () => router.push(`/crm/leads/${leadId}/convert`) } });
      } else if (hint && (to === "TRIAL_BOOKED" || to === "ATTENDED")) {
        toast.info(hint, { action: { label: "Open lead", onClick: () => router.push(`/crm/leads/${leadId}#book-trial`) } });
      } else {
        toast.error(hint ?? `Cannot move from ${LEAD_STATUS_LABEL[from]} to ${LEAD_STATUS_LABEL[to]}.`);
      }
      return;
    }
    if (to === "DROPPED") {
      setReason("");
      setPendingDrop({ leadId, from, to });
      return;
    }
    commit({ leadId, from, to });
  };

  return (
    <>
      <div className="-mx-4 flex snap-x gap-4 overflow-x-auto px-4 pb-4 sm:mx-0 sm:px-0">
        {columns.map((col) => (
          <section
            key={col.status}
            aria-label={LEAD_STATUS_LABEL[col.status]}
            onDragOver={(e) => {
              if (!canWrite) return;
              e.preventDefault();
              setDragOver(col.status);
            }}
            onDragLeave={() => setDragOver((s) => (s === col.status ? null : s))}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(null);
              const payload = e.dataTransfer.getData("application/x-racer-lead");
              if (!payload) return;
              const { leadId, from } = JSON.parse(payload) as { leadId: string; from: LeadStatusValue };
              requestMove(leadId, from, col.status);
            }}
            className={cn(
              "flex w-72 shrink-0 snap-start flex-col rounded-xl border bg-muted/40 transition-colors",
              dragOver === col.status && "border-primary bg-accent/50",
            )}
          >
            <header className="flex items-center justify-between gap-2 px-3 py-3">
              <h2 className="flex items-center gap-2 text-sm font-semibold">
                <span className={cn("size-2 rounded-full", COLUMN_ACCENT[col.status])} />
                {LEAD_STATUS_LABEL[col.status]}
              </h2>
              <span className="rounded-md bg-background px-2 py-0.5 text-xs tabular-nums text-muted-foreground">
                {col.total}
              </span>
            </header>
            <ul className="grid max-h-[calc(100dvh-16rem)] content-start gap-2 overflow-y-auto px-2 pb-2">
              {col.leads.map((lead) => (
                <li
                  key={lead.id}
                  draggable={canWrite}
                  onDragStart={(e) => {
                    e.dataTransfer.setData(
                      "application/x-racer-lead",
                      JSON.stringify({ leadId: lead.id, from: col.status }),
                    );
                    e.dataTransfer.effectAllowed = "move";
                  }}
                  className="group grid gap-1 rounded-lg border bg-card p-3 text-sm shadow-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <Link href={`/crm/leads/${lead.id}`} className="font-medium hover:underline">
                      {lead.childName} <span className="font-normal text-muted-foreground">({lead.childAge})</span>
                    </Link>
                    {canWrite ? (
                      <GripVertical className="size-4 shrink-0 cursor-grab text-muted-foreground/60" aria-hidden />
                    ) : null}
                  </div>
                  <p className="text-muted-foreground">{lead.parentName}</p>
                  <p className="text-xs text-muted-foreground">
                    {lead.branchCode}
                    {lead.courseName ? ` · ${lead.courseName}` : ""}
                  </p>
                  {lead.trialAt ? (
                    <p className="flex items-center gap-1 text-xs font-medium text-[oklch(0.5_0.12_70)] dark:text-warning">
                      <CalendarClock className="size-3.5" /> {trialFmt.format(new Date(lead.trialAt))}
                    </p>
                  ) : null}
                  {canWrite ? (
                    // Keyboard / touch alternative to drag-and-drop.
                    <NativeSelect
                      aria-label={`Move ${lead.childName}`}
                      value={col.status}
                      onChange={(e) => requestMove(lead.id, col.status, e.target.value as LeadStatusValue)}
                      className="mt-1 h-7 text-xs"
                    >
                      {LEAD_STATUSES.map((s) => (
                        <option key={s} value={s}>
                          {s === col.status ? `In ${LEAD_STATUS_LABEL[s]}` : `Move to ${LEAD_STATUS_LABEL[s]}`}
                        </option>
                      ))}
                    </NativeSelect>
                  ) : null}
                </li>
              ))}
              {col.leads.length === 0 ? (
                <li className="rounded-lg border border-dashed p-4 text-center text-xs text-muted-foreground">Empty</li>
              ) : null}
            </ul>
          </section>
        ))}
      </div>

      <dialog
        ref={dialogRef}
        onClose={() => setPendingDrop(null)}
        className="m-auto w-[min(28rem,calc(100vw-2rem))] rounded-xl border bg-background p-0 text-foreground shadow-xl backdrop:bg-black/40"
      >
        <form
          method="dialog"
          className="grid gap-4 p-5"
          onSubmit={(e) => {
            e.preventDefault();
            if (pendingDrop) commit(pendingDrop, reason);
            setPendingDrop(null);
          }}
        >
          <h2 className="text-lg font-semibold">Drop this lead?</h2>
          <Textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Reason (e.g. price, schedule, chose another course)"
            rows={3}
            required
            minLength={3}
            autoFocus
            aria-label="Drop reason"
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setPendingDrop(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="destructive">
              Drop lead
            </Button>
          </div>
        </form>
      </dialog>
    </>
  );
}
