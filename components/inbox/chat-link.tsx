"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { Link2, Unlink } from "lucide-react";
import { toast } from "sonner";
import { linkInboxChatAction, unlinkInboxChatAction } from "@/lib/actions/inbox.actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/** For a chat whose number WhatsApp hides: staff say which customer it is, and the chats merge. */
export function ChatLinkBar({ chatId, suggestions }: { chatId: string; suggestions: { phone: string; label: string }[] }) {
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  const link = (phone: string, label?: string) => {
    if (!window.confirm(`Gabungkan chat ini dengan ${label ? `${label} (${phone})` : phone}? Balasan berikutnya dikirim ke nomor itu.`)) return;
    startTransition(async () => {
      const res = await linkInboxChatAction({ chatId, phone });
      if (!res.ok) {
        toast.error(res.error.fieldErrors?.phone?.[0] ?? res.error.message);
        return;
      }
      toast.success("Chat digabung.");
      router.replace(`/inbox?${new URLSearchParams({ phone: res.data.phone })}`);
    });
  };

  return (
    <div className="grid gap-2 border-b bg-warning/10 px-4 py-2 text-xs">
      <p>WhatsApp menyembunyikan nomor ini. Pilih customer atau isi nomornya agar chat masuk dan keluar menjadi satu.</p>
      <div className="flex flex-wrap items-center gap-2">
        {suggestions.map((s) => (
          <Button key={s.phone} type="button" size="sm" variant="outline" disabled={pending} onClick={() => link(s.phone, s.label)}>
            <Link2 /> {s.label} · {s.phone}
          </Button>
        ))}
        <form
          className="flex gap-2"
          action={(fd) => {
            const phone = String(fd.get("phone") ?? "").trim();
            if (phone) link(phone);
          }}
        >
          <Input name="phone" inputMode="tel" placeholder="0812…" aria-label="Customer phone number" className="h-8 w-40" />
          <Button type="submit" size="sm" disabled={pending}>
            Gabungkan
          </Button>
        </form>
      </div>
    </div>
  );
}

export function ChatUnlinkButton({ phone }: { phone: string }) {
  const [pending, startTransition] = useTransition();
  return (
    <Button
      type="button"
      size="sm"
      variant="ghost"
      disabled={pending}
      onClick={() => {
        if (!window.confirm("Pisahkan lagi chat yang digabung ke nomor ini?")) return;
        startTransition(async () => {
          const res = await unlinkInboxChatAction({ phone });
          if (res.ok) toast.success("Chat dipisahkan.");
          else toast.error(res.error.message);
        });
      }}
    >
      <Unlink /> Pisahkan
    </Button>
  );
}
