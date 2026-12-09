"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { reverseJournalAction } from "@/lib/actions/finance.actions";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

export function ReverseJournalForm({ entryId, today }: { entryId: string; today: string }) {
  const router = useRouter();
  const [reason, setReason] = useState("");
  const [reverseOn, setReverseOn] = useState(today);
  const [pending, startTransition] = useTransition();

  return (
    <div className="grid gap-3">
      <p className="text-sm font-medium">Reverse this entry</p>
      <p className="text-sm text-muted-foreground">Posts an equal and opposite entry. Posted entries are never edited or deleted.</p>
      <div className="grid gap-3 sm:grid-cols-[1fr_10rem]">
        <Field label="Reason" htmlFor="reverse-reason">
          <Input id="reverse-reason" value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
        <Field label="Reversal date" htmlFor="reverse-on">
          <Input id="reverse-on" type="date" value={reverseOn} onChange={(e) => setReverseOn(e.target.value)} />
        </Field>
      </div>
      <Button
        variant="destructive"
        className="justify-self-start"
        disabled={pending || reason.trim().length < 3}
        onClick={() =>
          startTransition(async () => {
            const result = await reverseJournalAction({ entryId, reason, reverseOn });
            if (!result.ok) {
              toast.error(result.error.message);
              return;
            }
            toast.success(`Reversed by ${result.data.number}`);
            router.push(`/finance/journals/${result.data.entryId}`);
          })
        }
      >
        {pending ? <Loader2 className="animate-spin" /> : <Undo2 />} Reverse
      </Button>
    </div>
  );
}
