"use client";

import { useState, useTransition } from "react";
import { Loader2, Search } from "lucide-react";
import { searchGuardiansAction } from "@/lib/actions/people.actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils/cn";

export interface PickedGuardian {
  id: string;
  fullName: string;
  phone: string;
  email: string | null;
  children: string[];
}

/** Search the branch's parents by name, WhatsApp number or email and pick one. */
export function GuardianPicker({
  branchId,
  selected,
  onSelect,
  excludeIds = [],
  invalid,
}: {
  branchId: string;
  selected: PickedGuardian | null;
  onSelect: (g: PickedGuardian | null) => void;
  excludeIds?: string[];
  invalid?: boolean;
}) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<PickedGuardian[] | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const search = () => {
    if (!branchId) {
      setMessage("Choose the branch first.");
      return;
    }
    startTransition(async () => {
      const result = await searchGuardiansAction({ branchId, q });
      if (!result.ok) {
        setMessage(result.error.fieldErrors?.q?.[0] ?? result.error.message);
        setResults(null);
        return;
      }
      const rows = result.data.filter((g) => !excludeIds.includes(g.id));
      setMessage(rows.length ? null : "No parent found. Use \"New parent\" instead.");
      setResults(rows);
    });
  };

  if (selected) {
    return (
      <div className="flex items-center justify-between gap-2 rounded-md border bg-muted/30 px-3 py-2 text-sm">
        <div>
          <p className="font-medium">{selected.fullName}</p>
          <p className="text-muted-foreground">
            {selected.phone}
            {selected.email ? ` · ${selected.email}` : ""}
            {selected.children.length ? ` · parent of ${selected.children.join(", ")}` : ""}
          </p>
        </div>
        <Button type="button" size="sm" variant="ghost" onClick={() => onSelect(null)}>
          Change
        </Button>
      </div>
    );
  }

  return (
    <div className="grid gap-2">
      <div className="flex gap-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                search();
              }
            }}
            placeholder="Name, WhatsApp number or email"
            aria-label="Search parents"
            aria-invalid={invalid || undefined}
            className="pl-9"
          />
        </div>
        <Button type="button" variant="secondary" onClick={search} disabled={pending || q.trim().length < 2}>
          {pending ? <Loader2 className="animate-spin" /> : null} Search
        </Button>
      </div>
      {message ? <p className="text-sm text-muted-foreground">{message}</p> : null}
      {results?.length ? (
        <ul className="grid gap-1">
          {results.map((g) => (
            <li key={g.id}>
              <button
                type="button"
                onClick={() => onSelect(g)}
                className={cn("w-full rounded-md border px-3 py-2 text-left text-sm hover:bg-muted")}
              >
                <span className="font-medium">{g.fullName}</span>
                <span className="block text-muted-foreground">
                  {g.phone}
                  {g.children.length ? ` · parent of ${g.children.join(", ")}` : ""}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
