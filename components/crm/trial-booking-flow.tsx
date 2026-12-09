"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2 } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { LeadCaptureForm, type BranchOption, type CourseOption } from "./lead-capture-form";
import { TrialSlotPicker } from "./trial-slot-picker";

type Step = { name: "details" } | { name: "slot"; bookingToken: string } | { name: "already-booked" };

/** Two-step public flow: parent & child details → slot picker → confirmation page. */
export function TrialBookingFlow({ branches, courses }: { branches: BranchOption[]; courses: CourseOption[] }) {
  const router = useRouter();
  const [step, setStep] = useState<Step>({ name: "details" });

  return (
    <Card className="shadow-lg">
      <CardHeader>
        <ol className="mb-2 flex items-center gap-2 text-xs font-medium text-muted-foreground">
          <li className={step.name === "details" ? "text-primary" : ""}>1. Data anak</li>
          <li aria-hidden>→</li>
          <li className={step.name === "slot" ? "text-primary" : ""}>2. Pilih jadwal</li>
        </ol>
        <CardTitle className="text-xl">
          {step.name === "details" ? "Daftar Free Trial — gratis, 60 menit" : "Pilih jadwal Free Trial"}
        </CardTitle>
        <CardDescription>
          {step.name === "details"
            ? "Anak langsung merakit dan memprogram robot dengan kit kami. Tidak perlu membawa apa pun."
            : "Pilih tanggal dan jam yang paling cocok."}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {step.name === "details" && (
          <LeadCaptureForm
            branches={branches}
            courses={courses}
            onSubmitted={({ bookingToken, alreadyBooked }) =>
              setStep(alreadyBooked ? { name: "already-booked" } : { name: "slot", bookingToken })
            }
          />
        )}
        {step.name === "slot" && (
          <TrialSlotPicker
            bookingToken={step.bookingToken}
            onBooked={(publicToken) => router.push(`/free-trial/confirmed/${publicToken}`)}
          />
        )}
        {step.name === "already-booked" && (
          <div className="flex items-start gap-3 rounded-lg bg-muted/50 p-4 text-sm">
            <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-success" />
            <p>
              Anak Anda sudah memiliki jadwal Free Trial aktif. Detailnya ada di pesan WhatsApp konfirmasi kami. Ingin
              mengganti jadwal? Balas pesan tersebut dan tim kami akan membantu.
            </p>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
