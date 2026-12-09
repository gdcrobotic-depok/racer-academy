import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CalendarCheck, Clock, MapPin, Phone, XCircle } from "lucide-react";
import { prisma } from "@/lib/db/prisma";
import { formatDate, formatTime, timezoneLabel } from "@/lib/utils/dates";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Jadwal Free Trial", robots: { index: false, follow: false } };

export default async function TrialConfirmedPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!/^[a-f0-9]{64}$/.test(token)) notFound();

  // Token is 256-bit random and unique, so it is the access credential for this page.
  const booking = await prisma.trialBooking.findUnique({
    where: { publicToken: token },
    select: {
      status: true,
      lead: { select: { childName: true, parentName: true } },
      slot: {
        select: {
          startsAt: true,
          endsAt: true,
          room: { select: { name: true } },
          course: { select: { name: true } },
          branch: { select: { name: true, address: true, phone: true, timezone: true } },
        },
      },
    },
  });
  if (!booking) notFound();

  const { slot } = booking;
  const tz = slot.branch.timezone;
  const active = booking.status === "BOOKED" || booking.status === "CONFIRMED";

  return (
    <div className="mx-auto max-w-xl px-4 py-12">
      <Card>
        <CardHeader>
          {active ? (
            <CalendarCheck className="mb-2 size-10 text-success" />
          ) : (
            <XCircle className="mb-2 size-10 text-muted-foreground" />
          )}
          <CardTitle className="text-2xl">
            {active ? "Jadwal Free Trial terkonfirmasi!" : "Jadwal ini sudah tidak aktif"}
          </CardTitle>
          <CardDescription>
            {active
              ? `Terima kasih, ${booking.lead.parentName}. Kami sudah mengirim konfirmasi lewat WhatsApp.`
              : "Jadwal ini dibatalkan atau dipindahkan. Cek pesan WhatsApp terbaru dari kami."}
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 text-sm">
          <dl className="grid gap-3 rounded-lg bg-muted/50 p-4">
            <div>
              <dt className="text-muted-foreground">Peserta</dt>
              <dd className="font-medium">{booking.lead.childName}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Kelas</dt>
              <dd className="font-medium">{slot.course?.name ?? "Robotik & Coding (rekomendasi instruktur)"}</dd>
            </div>
            <div className="flex items-start gap-2">
              <Clock className="mt-0.5 size-4 text-muted-foreground" />
              <dd className="font-medium">
                {formatDate(slot.startsAt, tz)}
                <br />
                {formatTime(slot.startsAt, tz)}–{formatTime(slot.endsAt, tz)} {timezoneLabel(tz)}
              </dd>
            </div>
            <div className="flex items-start gap-2">
              <MapPin className="mt-0.5 size-4 text-muted-foreground" />
              <dd>
                <span className="font-medium">
                  RACER {slot.branch.name} · {slot.room.name}
                </span>
                {slot.branch.address ? <span className="block text-muted-foreground">{slot.branch.address}</span> : null}
              </dd>
            </div>
            {slot.branch.phone ? (
              <div className="flex items-center gap-2">
                <Phone className="size-4 text-muted-foreground" />
                <dd>{slot.branch.phone}</dd>
              </div>
            ) : null}
          </dl>
          {active ? (
            <p className="text-muted-foreground">
              Mohon datang 10 menit lebih awal. Kami mengirim pengingat H-1 dan 2 jam sebelum kelas.
            </p>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
