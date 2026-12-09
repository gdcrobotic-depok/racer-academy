"use client";

import { useRef, useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { addLeadNoteAction } from "@/lib/actions/lead.actions";
import { LEAD_ACTIVITY_LABEL, LEAD_NOTE_TYPES, type LeadNoteTypeValue } from "@/lib/constants/crm";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";

export function LeadNoteForm({ leadId }: { leadId: string }) {
  const [type, setType] = useState<LeadNoteTypeValue>("NOTE");
  const [pending, startTransition] = useTransition();
  const formRef = useRef<HTMLFormElement>(null);

  const submit = (formData: FormData) =>
    startTransition(async () => {
      const result = await addLeadNoteAction({ leadId, type, content: formData.get("content") });
      if (!result.ok) {
        toast.error(result.error.fieldErrors?.content?.[0] ?? result.error.message);
        return;
      }
      formRef.current?.reset();
    });

  return (
    <form ref={formRef} action={submit} className="grid gap-2">
      <Textarea name="content" placeholder="Log a call, WhatsApp chat or note…" rows={3} aria-label="Activity note" />
      <div className="flex items-center justify-between gap-2">
        <div className="w-40">
          <NativeSelect
            value={type}
            onChange={(e) => setType(e.target.value as LeadNoteTypeValue)}
            aria-label="Activity type"
          >
            {LEAD_NOTE_TYPES.map((t) => (
              <option key={t} value={t}>
                {LEAD_ACTIVITY_LABEL[t]}
              </option>
            ))}
          </NativeSelect>
        </div>
        <Button type="submit" size="sm" disabled={pending}>
          {pending ? <Loader2 className="animate-spin" /> : null} Add
        </Button>
      </div>
    </form>
  );
}
