"use client";

import { useRef, useTransition } from "react";
import { Loader2, Send } from "lucide-react";
import { toast } from "sonner";
import { sendInboxReplyAction } from "@/lib/actions/inbox.actions";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

export function InboxReplyForm({ phone }: { phone: string }) {
  const [pending, startTransition] = useTransition();
  const formRef = useRef<HTMLFormElement>(null);

  const submit = (formData: FormData) =>
    startTransition(async () => {
      const result = await sendInboxReplyAction({ phone, body: formData.get("body") });
      if (!result.ok) {
        toast.error(result.error.fieldErrors?.body?.[0] ?? result.error.message);
        return;
      }
      formRef.current?.reset();
    });

  return (
    <form ref={formRef} action={submit} className="flex items-end gap-2 border-t p-3">
      <Textarea
        name="body"
        rows={2}
        maxLength={4000}
        placeholder="Tulis pesan WhatsApp…"
        aria-label="WhatsApp message"
        className="min-h-0 flex-1 resize-none"
        onKeyDown={(e) => {
          // Ctrl/Cmd+Enter sends; Enter alone keeps new lines.
          if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            formRef.current?.requestSubmit();
          }
        }}
      />
      <Button type="submit" disabled={pending} aria-label="Send">
        {pending ? <Loader2 className="animate-spin" /> : <Send />} Send
      </Button>
    </form>
  );
}
