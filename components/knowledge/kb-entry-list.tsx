"use client";

import { useState, useTransition } from "react";
import { Archive, Check, ExternalLink, Loader2, Pencil, Plus, RotateCcw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { deleteKbEntryAction, resetKbEntryAction, saveKbEntryAction, setKbStatusAction } from "@/lib/actions/knowledge.actions";
import { Badge, type BadgeVariant } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";

type Source = "MANUAL" | "DATABASE" | "WEBSITE" | "WHATSAPP";
type Status = "ACTIVE" | "DRAFT" | "ARCHIVED";

export interface KbEntryRow {
  id: string;
  title: string;
  content: string;
  source: Source;
  status: Status;
  branchId: string | null;
  sourceUrl: string | null;
  staffEdited: boolean;
  useCount: number;
  lastUsedAt: string | null;
  updatedAt: string;
  updatedBy: string | null;
}

interface Draft {
  id?: string;
  source: Source;
  title: string;
  content: string;
  status: Status;
  branchId: string | null;
}

const SOURCE_LABEL: Record<Source, string> = { MANUAL: "Manual", DATABASE: "Academy data", WEBSITE: "Website", WHATSAPP: "WhatsApp" };
const STATUS: Record<Status, { label: string; variant: BadgeVariant }> = {
  ACTIVE: { label: "Active", variant: "success" },
  DRAFT: { label: "Needs review", variant: "warning" },
  ARCHIVED: { label: "Archived", variant: "secondary" },
};
const date = (iso: string) => new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Jakarta", dateStyle: "medium" }).format(new Date(iso));

export function KbEntryList({ entries, branches }: { entries: KbEntryRow[]; branches: { id: string; name: string }[] }) {
  const [editing, setEditing] = useState<Draft | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const branchName = (id: string | null) => (id ? (branches.find((b) => b.id === id)?.name ?? "?") : null);

  const run = (fn: () => Promise<{ ok: boolean; error?: { message: string; fieldErrors?: Record<string, string[] | undefined> } }>, ok?: string) =>
    startTransition(async () => {
      const res = await fn();
      if (res.ok) {
        if (ok) toast.success(ok);
        return;
      }
      const fe = res.error?.fieldErrors;
      toast.error(fe?.content?.[0] ?? fe?.title?.[0] ?? res.error?.message ?? "Failed.");
    });

  const save = () => {
    if (!editing) return;
    startTransition(async () => {
      const res = await saveKbEntryAction({ ...editing, branchId: editing.branchId ?? "" });
      if (!res.ok) {
        const fe = res.error.fieldErrors;
        toast.error(fe?.content?.[0] ?? fe?.title?.[0] ?? res.error.message);
        return;
      }
      toast.success("Saved.");
      setEditing(null);
    });
  };

  const editor = editing ? (
    <div className="grid gap-3 rounded-md border bg-muted/30 p-3">
      {editing.id && editing.source !== "MANUAL" ? (
        <p className="text-xs text-muted-foreground">
          This entry came from {SOURCE_LABEL[editing.source].toLowerCase()}. After you save, syncs no longer change it.
        </p>
      ) : null}
      <div className="grid gap-1.5">
        <Label htmlFor="kb-title">Question / topic</Label>
        <Input id="kb-title" maxLength={300} value={editing.title} onChange={(e) => setEditing({ ...editing, title: e.target.value })} />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="kb-content">Answer / content</Label>
        <Textarea
          id="kb-content"
          rows={8}
          maxLength={12000}
          value={editing.content}
          onChange={(e) => setEditing({ ...editing, content: e.target.value })}
          placeholder="What the agent may tell parents. Facts only: prices, rules, addresses, how to register…"
        />
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <div className="grid w-52 gap-1.5">
          <Label htmlFor="kb-branch">Branch</Label>
          <NativeSelect id="kb-branch" value={editing.branchId ?? ""} onChange={(e) => setEditing({ ...editing, branchId: e.target.value || null })}>
            <option value="">All branches</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="grid w-44 gap-1.5">
          <Label htmlFor="kb-status">Status</Label>
          <NativeSelect id="kb-status" value={editing.status} onChange={(e) => setEditing({ ...editing, status: e.target.value as Status })}>
            <option value="ACTIVE">Active</option>
            <option value="DRAFT">Draft</option>
            <option value="ARCHIVED">Archived</option>
          </NativeSelect>
        </div>
      </div>
      <div className="flex gap-2">
        <Button type="button" onClick={save} disabled={pending}>
          {pending ? <Loader2 className="animate-spin" /> : null} Save
        </Button>
        <Button type="button" variant="outline" onClick={() => setEditing(null)}>
          Cancel
        </Button>
      </div>
    </div>
  ) : null;

  return (
    <div className="grid gap-3">
      {editing && !editing.id ? editor : (
        <div>
          <Button type="button" variant="outline" onClick={() => setEditing({ source: "MANUAL", title: "", content: "", status: "ACTIVE", branchId: null })}>
            <Plus /> Add entry
          </Button>
        </div>
      )}

      {entries.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No entries here. Sync Racer Academy data and the website above, or add the questions parents ask most: address and
          parking, what to bring, make-up class policy, payment methods, promos.
        </p>
      ) : (
        <ul className="divide-y rounded-md border">
          {entries.map((e) => {
            const isOpen = open === e.id;
            if (editing?.id === e.id) return <li key={e.id} className="p-3">{editor}</li>;
            return (
              <li key={e.id} className="grid gap-2 p-3">
                <div className="flex items-start justify-between gap-3">
                  <button type="button" className="min-w-0 text-left" onClick={() => setOpen(isOpen ? null : e.id)} aria-expanded={isOpen}>
                    <span className="flex flex-wrap items-center gap-1.5 font-medium">
                      {e.title}
                      <Badge variant={STATUS[e.status].variant}>{STATUS[e.status].label}</Badge>
                      <Badge variant="outline">{SOURCE_LABEL[e.source]}</Badge>
                      {branchName(e.branchId) ? <Badge variant="info">{branchName(e.branchId)}</Badge> : null}
                      {e.staffEdited && e.source !== "MANUAL" ? <Badge variant="secondary">edited by staff</Badge> : null}
                      {e.status === "DRAFT" && !e.content.trim() ? <Badge variant="destructive">no answer yet</Badge> : null}
                    </span>
                    <span className={`block text-sm whitespace-pre-wrap text-muted-foreground ${isOpen ? "" : "line-clamp-2"}`}>
                      {e.content || "Nobody answered this in the chats yet. Write the answer and activate it."}
                    </span>
                  </button>
                  <div className="flex shrink-0 gap-1">
                    {e.status !== "ACTIVE" && e.content.trim() ? (
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        aria-label={`Activate ${e.title}`}
                        title="Activate"
                        disabled={pending}
                        onClick={() => run(() => setKbStatusAction({ id: e.id, status: "ACTIVE" }), "Activated.")}
                      >
                        <Check />
                      </Button>
                    ) : null}
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label={`Edit ${e.title}`}
                      title="Edit"
                      onClick={() => setEditing({ id: e.id, source: e.source, title: e.title, content: e.content, status: e.status === "DRAFT" && e.content.trim() ? "ACTIVE" : e.status, branchId: e.branchId })}
                    >
                      <Pencil />
                    </Button>
                    {e.status !== "ARCHIVED" ? (
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        aria-label={`Archive ${e.title}`}
                        title="Archive (the agent stops using it)"
                        disabled={pending}
                        onClick={() => run(() => setKbStatusAction({ id: e.id, status: "ARCHIVED" }), "Archived.")}
                      >
                        <Archive />
                      </Button>
                    ) : null}
                    {(e.source === "DATABASE" || e.source === "WEBSITE") && e.staffEdited ? (
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        aria-label={`Give ${e.title} back to its source`}
                        title="Let the next sync update it again"
                        disabled={pending}
                        onClick={() => {
                          if (window.confirm("The next sync will overwrite your edits with the source text. Continue?")) {
                            run(() => resetKbEntryAction({ id: e.id }), "The next sync will update it.");
                          }
                        }}
                      >
                        <RotateCcw />
                      </Button>
                    ) : null}
                    {e.source === "MANUAL" || e.source === "WHATSAPP" ? (
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        aria-label={`Delete ${e.title}`}
                        title="Delete"
                        disabled={pending}
                        onClick={() => {
                          if (window.confirm("Delete this entry?")) run(() => deleteKbEntryAction({ id: e.id }));
                        }}
                      >
                        <Trash2 />
                      </Button>
                    ) : null}
                  </div>
                </div>
                {isOpen ? (
                  <p className="flex flex-wrap gap-x-3 text-xs text-muted-foreground">
                    <span>Used in {e.useCount} replies{e.lastUsedAt ? `, last ${date(e.lastUsedAt)}` : ""}</span>
                    <span>
                      Updated {date(e.updatedAt)}
                      {e.updatedBy ? ` by ${e.updatedBy}` : ""}
                    </span>
                    {e.sourceUrl ? (
                      <a href={e.sourceUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 underline">
                        Source <ExternalLink className="size-3" />
                      </a>
                    ) : null}
                  </p>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
