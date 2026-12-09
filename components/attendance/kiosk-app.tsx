"use client";

import { useCallback, useEffect, useState, useTransition } from "react";
import { Delete, Loader2, Lock } from "lucide-react";
import { BrandLogo } from "@/components/layout/brand-logo";
import { toast } from "sonner";
import { kioskLoginAction, kioskMarkAction, type KioskState } from "@/lib/actions/kiosk.actions";
import type { AttendanceStatusValue } from "@/lib/constants/operations";
import { formatTime } from "@/lib/utils/dates";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { AttendanceButtons } from "./attendance-buttons";

/** Locks after this long without a tap, in addition to the token expiry. */
const IDLE_LOCK_MS = 3 * 60_000;

export function KioskApp({ branchCode, branchName }: { branchCode: string; branchName: string }) {
  const [state, setState] = useState<KioskState | null>(null);
  const [employeeCode, setEmployeeCode] = useState("");
  const [pin, setPin] = useState("");
  const [lastActivity, setLastActivity] = useState(() => Date.now());
  const [pending, startTransition] = useTransition();

  const lock = useCallback(() => {
    setState(null);
    setPin("");
    setEmployeeCode("");
  }, []);

  // Auto-lock on idle or token expiry so an unattended tablet never stays unlocked.
  useEffect(() => {
    if (!state) return;
    const id = setInterval(() => {
      if (Date.now() - lastActivity > IDLE_LOCK_MS || Date.now() > new Date(state.expiresAt).getTime()) lock();
    }, 5_000);
    return () => clearInterval(id);
  }, [state, lastActivity, lock]);

  const login = () =>
    startTransition(async () => {
      const result = await kioskLoginAction({ branchCode, employeeCode, pin });
      setPin("");
      if (!result.ok) {
        toast.error(result.error.message);
        return;
      }
      setLastActivity(Date.now());
      setState(result.data);
    });

  const mark = (sessionId: string, studentId: string, status: AttendanceStatusValue) => {
    if (!state) return;
    setLastActivity(Date.now());
    startTransition(async () => {
      const result = await kioskMarkAction({ kioskToken: state.kioskToken, sessionId, studentId, status });
      if (!result.ok) {
        toast.error(result.error.message);
        if (result.error.code === "UNAUTHORIZED") lock();
        return;
      }
      setState((s) => (s ? { ...s, sessions: s.sessions.map((x) => (x.id === sessionId ? result.data : x)) } : s));
    });
  };

  if (!state) {
    const press = (d: string) => setPin((p) => (p.length < 6 ? p + d : p));
    return (
      <div className="grid min-h-dvh place-items-center p-4">
        <Card className="w-full max-w-sm">
          <CardHeader className="text-center">
            <BrandLogo className="mx-auto mb-2 size-20" priority />
            <CardTitle>Attendance kiosk · {branchName}</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4">
            <Input
              placeholder="Employee code"
              value={employeeCode}
              onChange={(e) => setEmployeeCode(e.target.value.toUpperCase())}
              autoComplete="off"
              aria-label="Employee code"
              className="h-12 text-center text-lg"
            />
            <div className="flex justify-center gap-2" aria-label={`${pin.length} of 6 digits entered`}>
              {Array.from({ length: 6 }, (_, i) => (
                <span key={i} className={`size-3 rounded-full ${i < pin.length ? "bg-primary" : "bg-muted"}`} />
              ))}
            </div>
            <div className="grid grid-cols-3 gap-2">
              {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
                <Button key={d} variant="outline" className="h-14 text-xl" onClick={() => press(d)}>
                  {d}
                </Button>
              ))}
              <Button variant="ghost" className="h-14" aria-label="Delete" onClick={() => setPin((p) => p.slice(0, -1))}>
                <Delete />
              </Button>
              <Button variant="outline" className="h-14 text-xl" onClick={() => press("0")}>
                0
              </Button>
              <Button className="h-14" disabled={pending || pin.length !== 6 || employeeCode.length < 2} onClick={login}>
                {pending ? <Loader2 className="animate-spin" /> : "Go"}
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto grid max-w-4xl gap-4 p-4" onPointerDown={() => setLastActivity(Date.now())}>
      <header className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold">{state.teacherName}</h1>
          <p className="text-sm text-muted-foreground">{state.branchName} · today&apos;s classes</p>
        </div>
        <Button variant="outline" onClick={lock}>
          <Lock /> Lock
        </Button>
      </header>

      {state.sessions.length === 0 ? (
        <p className="rounded-lg border bg-background p-6 text-center text-muted-foreground">You have no classes here today.</p>
      ) : null}

      {state.sessions.map((s) => {
        const open = s.status === "SCHEDULED" || s.status === "IN_PROGRESS";
        return (
          <Card key={s.id}>
            <CardHeader>
              <CardTitle className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  {formatTime(s.startsAt, s.timeZone)}–{formatTime(s.endsAt, s.timeZone)} · {s.courseName}
                </span>
                <span className="text-sm font-normal text-muted-foreground">
                  {s.roomName} · {s.roster.filter((r) => r.status === "PRESENT" || r.status === "LATE").length}/{s.roster.length} present
                </span>
              </CardTitle>
            </CardHeader>
            <CardContent>
              {!open ? <p className="mb-2 text-sm text-muted-foreground">This session is {s.status.toLowerCase()}.</p> : null}
              <ul className="divide-y">
                {s.roster.map((r) => (
                  <li key={r.studentId} className="grid gap-2 py-3 sm:grid-cols-[1fr_22rem] sm:items-center">
                    <span className="font-medium">{r.name}</span>
                    <AttendanceButtons
                      label={`Attendance for ${r.name}`}
                      value={r.status}
                      disabled={!open || pending}
                      onChange={(status) => mark(s.id, r.studentId, status)}
                    />
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        );
      })}
      <p className="text-center text-xs text-muted-foreground">Locks automatically after 3 minutes without activity.</p>
    </div>
  );
}
