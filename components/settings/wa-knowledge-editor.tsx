"use client";

import { useState, useTransition } from "react";
import { Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { deleteKnowledgeAction, saveKnowledgeAction } from "@/lib/actions/wa-agent.actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

export interface KnowledgeEntry {
  id: string;
  title: string;
  content: string;
  branchId: string | null;
  isActive: boolean;
}

type Draft = Omit<KnowledgeEntry, "id"> & { id?: string };
const EMPTY: Draft = { title: "", content: "", branchId: null, isActive: true };

/** FAQ the agents search before answering. */
export function WaKnowledgeEditor({ entries, branches }: { entries: KnowledgeEntry[]; branches: { id: string; name: string }[] }) {
  const [editing, setEditing] = useState<Draft | null>(null);
  const [pending, startTransition] = useTransition();
  const branchName = (id: string | null) => (id ? (branches.find((b) => b.id === id)?.name ?? "?") : "All branches");

  const save = () =>
    editing &&
    startTransition(async () => {
      const res = await saveKnowledgeAction({ ...editing, branchId: editing.branchId ?? "" });
      if (!res.ok) {
        const fe = res.error.fieldErrors;
        toast.error(fe?.title?.[0] ?? fe?.content?.[0] ?? res.error.message);
        return;
      }
      toast.success("Saved.");
      setEditing(null);
    });

  const remove = (id: string) => {
    if (!window.confirm("Delete this FAQ entry?")) return;
    startTransition(async () => {
      const res = await deleteKnowledgeAction({ id });
      if (!res.ok) toast.error(res.error.message);
    });
  };

  return (
    <div className="grid gap-3">
      {entries.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No entries yet. Add the questions parents ask most: address and parking, opening hours, what to bring, trial rules,
          make-up class policy, promos.
        </p>
      ) : (
        <ul className="divide-y rounded-md border">
          {entries.map((e) => (
            <li key={e.id} className="flex items-start justify-between gap-3 p-3">
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-2 font-medium">
                  {e.title}
                  <Badge variant="outline">{branchName(e.branchId)}</Badge>
                  {!e.isActive ? <Badge variant="warning">Off</Badge> : null}
                </p>
                <p className="line-clamp-2 text-sm whitespace-pre-wrap text-muted-foreground">{e.content}</p>
              </div>
              <div className="flex shrink-0 gap-1">
                <Button type="button" size="icon" variant="ghost" aria-label={`Edit ${e.title}`} onClick={() => setEditing(e)}>
                  <Pencil />
                </Button>
                <Button type="button" size="icon" variant="ghost" aria-label={`Delete ${e.title}`} onClick={() => remove(e.id)} disabled={pending}>
                  <Trash2 />
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {editing ? (
        <div className="grid gap-3 rounded-md border p-3">
          <div className="grid gap-1.5">
            <Label htmlFor="kb-title">Question / topic</Label>
            <Input id="kb-title" maxLength={200} value={editing.title} onChange={(e) => setEditing({ ...editing, title: e.target.value })} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="kb-content">Answer</Label>
            <Textarea
              id="kb-content"
              rows={6}
              maxLength={8000}
              value={editing.content}
              onChange={(e) => setEditing({ ...editing, content: e.target.value })}
            />
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <label className="flex items-center gap-2 text-sm">
              Branch
              <select
                className="h-9 rounded-md border bg-background px-2"
                value={editing.branchId ?? ""}
                onChange={(e) => setEditing({ ...editing, branchId: e.target.value || null })}
              >
                <option value="">All branches</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={editing.isActive} onChange={(e) => setEditing({ ...editing, isActive: e.target.checked })} />
              Active
            </label>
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
      ) : (
        <div>
          <Button type="button" variant="outline" onClick={() => setEditing({ ...EMPTY })}>
            <Plus /> Add FAQ entry
          </Button>
        </div>
      )}
    </div>
  );
}
