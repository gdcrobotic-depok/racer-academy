"use client";

import { useState, useTransition } from "react";
import { Loader2, Search } from "lucide-react";
import { toast } from "sonner";
import { askKnowledgeAction, type AskResult } from "@/lib/actions/knowledge.actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";

const SOURCE_LABEL: Record<string, string> = { MANUAL: "Manual", DATABASE: "Academy data", WEBSITE: "Website", WHATSAPP: "WhatsApp" };

/** Staff test: what the agent finds for a question and the reply it could write. Sends nothing. */
export function KbAskBox({ branches, disabled }: { branches: { id: string; name: string }[]; disabled: boolean }) {
  const [question, setQuestion] = useState("");
  const [branchId, setBranchId] = useState("");
  const [result, setResult] = useState<AskResult | null>(null);
  const [pending, startTransition] = useTransition();

  const ask = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      const res = await askKnowledgeAction({ question, branchId });
      if (res.ok) setResult(res.data);
      else toast.error(res.error.fieldErrors?.question?.[0] ?? res.error.message);
    });
  };

  return (
    <div className="grid gap-3">
      <form onSubmit={ask} className="flex flex-wrap items-end gap-2">
        <div className="min-w-60 flex-1">
          <Input
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            maxLength={500}
            placeholder="e.g. Berapa biaya kelas robotik untuk anak 8 tahun?"
            aria-label="Question"
            disabled={disabled}
          />
        </div>
        {branches.length > 1 ? (
          <div className="w-48">
            <NativeSelect value={branchId} onChange={(e) => setBranchId(e.target.value)} aria-label="Branch of the asker" disabled={disabled}>
              <option value="">Unknown branch</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </NativeSelect>
          </div>
        ) : null}
        <Button type="submit" disabled={disabled || pending || question.trim().length < 3}>
          {pending ? <Loader2 className="animate-spin" /> : <Search />} Ask
        </Button>
      </form>
      {disabled ? <p className="text-sm text-muted-foreground">ANTHROPIC_API_KEY is not set on the server.</p> : null}

      {result ? (
        <div className="grid gap-3">
          <div className="rounded-md border bg-muted/30 p-3">
            <p className="mb-1 text-xs font-medium text-muted-foreground uppercase">Reply the agent could write</p>
            <p className="text-sm whitespace-pre-wrap">
              {result.answer ?? "Nothing in the knowledge base matches. The agent would say a staff member will confirm. Add an entry for this question."}
            </p>
          </div>
          {result.hits.length ? (
            <div>
              <p className="mb-1 text-xs font-medium text-muted-foreground uppercase">Entries found ({result.hits.length})</p>
              <ol className="grid gap-2 text-sm">
                {result.hits.map((h, i) => (
                  <li key={i} className="rounded-md border p-2">
                    <span className="flex flex-wrap items-center gap-1.5 font-medium">
                      {i + 1}. {h.title}
                      <Badge variant="outline">{SOURCE_LABEL[h.source] ?? h.source}</Badge>
                      {h.branchCode ? <Badge variant="info">{h.branchCode}</Badge> : null}
                    </span>
                    <span className="line-clamp-3 block whitespace-pre-wrap text-muted-foreground">{h.content}</span>
                  </li>
                ))}
              </ol>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
