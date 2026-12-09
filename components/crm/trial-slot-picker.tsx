"use client";

import { useCallback, useEffect, useMemo, useState, useTransition } from "react";
import { CalendarDays, Loader2, MessageCircle, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import {
  bookPublicTrialAction,
  getPublicTrialSlotsAction,
  type PublicSlotsResult,
} from "@/lib/actions/public-trial.actions";
import { dateKeyInZone, formatShortDate, formatTime, timezoneLabel } from "@/lib/utils/dates";
import { cn } from "@/lib/utils/cn";
import { Button } from "@/components/ui/button";

interface Props {
  bookingToken: string;
  onBooked: (publicToken: string) => void;
}

export function TrialSlotPicker({ bookingToken, onBooked }: Props) {
  const [data, setData] = useState<PublicSlotsResult | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [selectedSlot, setSelectedSlot] = useState<string | null>(null);
  const [loading, startLoading] = useTransition();
  const [booking, startBooking] = useTransition();

  const load = useCallback(() => {
    startLoading(async () => {
      const result = await getPublicTrialSlotsAction(bookingToken);
      if (!result.ok) {
        setLoadError(result.error.message);
        return;
      }
      setLoadError(null);
      setData(result.data);
      setSelectedSlot(null);
    });
  }, [bookingToken]);

  useEffect(load, [load]);

  const days = useMemo(() => {
    if (!data) return [];
    const map = new Map<string, PublicSlotsResult["slots"]>();
    for (const slot of data.slots) {
      const key = dateKeyInZone(slot.startsAt, data.timeZone);
      map.set(key, [...(map.get(key) ?? []), slot]);
    }
    return [...map.entries()].map(([key, slots]) => ({ key, slots }));
  }, [data]);

  const activeDay = days.find((d) => d.key === selectedDay) ?? days[0];

  const confirm = () => {
    if (!selectedSlot) return;
    startBooking(async () => {
      const result = await bookPublicTrialAction({ bookingToken, slotId: selectedSlot });
      if (result.ok) {
        onBooked(result.data.publicToken);
        return;
      }
      toast.error(result.error.message);
      if (result.error.code === "CONFLICT") load();
    });
  };

  if (loadError) {
    return (
      <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
        {loadError}
      </div>
    );
  }

  if (!data || (loading && days.length === 0)) {
    return (
      <div className="flex items-center gap-2 py-10 text-muted-foreground">
        <Loader2 className="size-4 animate-spin" /> Memuat jadwal…
      </div>
    );
  }

  if (days.length === 0) {
    return (
      <div className="grid gap-3 rounded-lg border bg-muted/40 p-6 text-sm">
        <div className="flex items-center gap-2 font-medium">
          <MessageCircle className="size-4 text-primary" /> Jadwal trial di {data.branchName} sedang penuh
        </div>
        <p className="text-muted-foreground">
          Data Anda sudah kami terima. Tim kami akan menghubungi lewat WhatsApp untuk mencarikan jadwal yang pas.
        </p>
      </div>
    );
  }

  const tz = data.timeZone;

  return (
    <div className="grid gap-5">
      <div className="flex items-center justify-between gap-3">
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <CalendarDays className="size-4" /> RACER {data.branchName} · waktu {timezoneLabel(tz)}
        </p>
        <Button variant="ghost" size="sm" onClick={load} disabled={loading} aria-label="Muat ulang jadwal">
          <RefreshCw className={cn(loading && "animate-spin")} />
        </Button>
      </div>

      <div role="tablist" aria-label="Pilih tanggal" className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
        {days.map((d) => {
          const active = d.key === activeDay?.key;
          return (
            <button
              key={d.key}
              role="tab"
              aria-selected={active}
              onClick={() => {
                setSelectedDay(d.key);
                setSelectedSlot(null);
              }}
              className={cn(
                "shrink-0 rounded-lg border px-4 py-2 text-sm font-medium transition-colors",
                active ? "border-primary bg-primary text-primary-foreground" : "bg-background hover:bg-accent",
              )}
            >
              {formatShortDate(d.slots[0]!.startsAt, tz)}
            </button>
          );
        })}
      </div>

      <div role="radiogroup" aria-label="Pilih jam" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {activeDay?.slots.map((slot) => {
          const active = slot.id === selectedSlot;
          return (
            <button
              key={slot.id}
              role="radio"
              aria-checked={active}
              onClick={() => setSelectedSlot(slot.id)}
              className={cn(
                "grid gap-0.5 rounded-lg border p-3 text-left transition-colors",
                active ? "border-primary bg-accent ring-2 ring-primary/30" : "bg-background hover:bg-accent/60",
              )}
            >
              <span className="font-semibold">
                {formatTime(slot.startsAt, tz)}–{formatTime(slot.endsAt, tz)}
              </span>
              <span className="text-xs text-muted-foreground">
                {slot.courseName ?? "Semua kelas"} · sisa {slot.seatsLeft} kursi
              </span>
            </button>
          );
        })}
      </div>

      <Button size="lg" onClick={confirm} disabled={!selectedSlot || booking} className="w-full sm:w-auto sm:justify-self-start">
        {booking ? <Loader2 className="animate-spin" /> : null}
        Konfirmasi jadwal Free Trial
      </Button>
    </div>
  );
}
