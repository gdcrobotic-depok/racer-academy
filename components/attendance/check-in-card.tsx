"use client";

import { useState, useTransition } from "react";
import { CheckCircle2, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { qrCheckInAction } from "@/lib/actions/attendance.actions";
import { formatTime, timezoneLabel } from "@/lib/utils/dates";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

interface Context {
  courseName: string;
  batchName: string;
  branchName: string;
  startsAt: string;
  timeZone: string;
  students: { id: string; fullName: string; nickname: string | null; status: string | null }[];
}

export function CheckInCard({ token, context }: { token: string; context: Context }) {
  const [checked, setChecked] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      context.students.filter((s) => s.status === "PRESENT" || s.status === "LATE").map((s) => [s.id, s.status!]),
    ),
  );
  const [pending, startTransition] = useTransition();
  const tz = context.timeZone;

  const checkIn = (studentId: string) =>
    startTransition(async () => {
      const result = await qrCheckInAction({ token, studentId });
      if (!result.ok) {
        toast.error(result.error.message);
        return;
      }
      setChecked((c) => ({ ...c, [studentId]: result.data.status }));
      toast.success(`${result.data.name} tercatat ${result.data.status === "LATE" ? "hadir (terlambat)" : "hadir"}`);
    });

  return (
    <Card className="mx-auto max-w-md">
      <CardHeader>
        <CardTitle>Absensi kelas</CardTitle>
        <CardDescription>
          {context.courseName} · {context.batchName} · RACER {context.branchName} · mulai {formatTime(context.startsAt, tz)}{" "}
          {timezoneLabel(tz)}
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3">
        {context.students.length === 0 ? (
          <p className="text-sm text-muted-foreground">Tidak ada anak Anda yang terdaftar di kelas ini.</p>
        ) : null}
        {context.students.map((s) => {
          const done = checked[s.id];
          return (
            <div key={s.id} className="flex items-center justify-between gap-3 rounded-lg border p-3">
              <span className="font-medium">{s.nickname ?? s.fullName}</span>
              {done ? (
                <span className="flex items-center gap-1 text-sm text-success">
                  <CheckCircle2 className="size-4" /> {done === "LATE" ? "Hadir (terlambat)" : "Hadir"}
                </span>
              ) : (
                <Button disabled={pending} onClick={() => checkIn(s.id)}>
                  {pending ? <Loader2 className="animate-spin" /> : null} Hadir
                </Button>
              )}
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}
