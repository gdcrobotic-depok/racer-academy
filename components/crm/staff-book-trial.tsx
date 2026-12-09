"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { CalendarPlus, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { staffBookTrialAction } from "@/lib/actions/trial.actions";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";

export interface SlotOption {
  id: string;
  label: string;
}

export function StaffBookTrial({ leadId, slots }: { leadId: string; slots: SlotOption[] }) {
  const [slotId, setSlotId] = useState("");
  const [pending, startTransition] = useTransition();

  if (slots.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        No open trial slots in the next 30 days.{" "}
        <Link href="/crm/trial-slots" className="text-primary hover:underline">
          Create slots
        </Link>
      </p>
    );
  }

  const book = () =>
    startTransition(async () => {
      const result = await staffBookTrialAction({ leadId, slotId });
      if (!result.ok) {
        toast.error(result.error.message);
        return;
      }
      toast.success("Trial booked — confirmation queued on WhatsApp");
      setSlotId("");
    });

  return (
    <div className="grid gap-2 rounded-lg border border-dashed p-3">
      <p className="text-sm font-medium">Book a trial</p>
      <NativeSelect value={slotId} onChange={(e) => setSlotId(e.target.value)} aria-label="Trial slot">
        <option value="">Choose a slot…</option>
        {slots.map((s) => (
          <option key={s.id} value={s.id}>
            {s.label}
          </option>
        ))}
      </NativeSelect>
      <Button size="sm" disabled={!slotId || pending} onClick={book} className="justify-self-start">
        {pending ? <Loader2 className="animate-spin" /> : <CalendarPlus />} Book trial
      </Button>
    </div>
  );
}
