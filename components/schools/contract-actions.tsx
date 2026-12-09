"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { CalendarPlus, CheckCircle2, FileDown, Loader2, Pencil, ReceiptText, Send, UserPlus, XCircle } from "lucide-react";
import {
  addRosterAction,
  contractActionAction,
  generateContractInvoicesAction,
  regenerateSessionsAction,
  withdrawRosterAction,
} from "@/lib/actions/schools.actions";
import type { ContractStatusValue } from "@/lib/constants/schools";
import { Button } from "@/components/ui/button";
import { Field, fieldA11y } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useRunner } from "./use-runner";

export function ContractActions({
  contractId,
  status,
  today,
  canBill,
  canManage,
}: {
  contractId: string;
  status: ContractStatusValue;
  today: string;
  canBill: boolean;
  canManage: boolean;
}) {
  const { pending, run } = useRunner();
  const [activating, setActivating] = useState(false);
  const act = (action: string, extra: Record<string, string | undefined> = {}) =>
    run(() => contractActionAction({ contractId, action, ...extra }), { success: (d) => d.message });

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap gap-2">
        <Button asChild size="sm" variant="outline">
          <a href={`/api/schools/contracts/${contractId}/pdf`} target="_blank" rel="noopener noreferrer">
            <FileDown /> Contract PDF
          </a>
        </Button>
        {canManage && (status === "DRAFT" || status === "SENT") ? (
          <>
            <Button asChild size="sm" variant="outline">
              <Link href={`/schools/contracts/${contractId}/edit`}>
                <Pencil /> Edit
              </Link>
            </Button>
            {status === "DRAFT" ? (
              <Button size="sm" variant="outline" disabled={pending} onClick={() => act("send")}>
                <Send /> Mark as sent
              </Button>
            ) : null}
            <Button size="sm" disabled={pending} onClick={() => setActivating((x) => !x)}>
              <CheckCircle2 /> Signed — activate
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={pending}
              onClick={() => {
                if (status === "DRAFT") {
                  if (window.confirm("Delete this draft contract?")) act("delete");
                } else {
                  const reason = window.prompt("Why is the contract cancelled?")?.trim();
                  if (reason) act("cancel", { reason });
                }
              }}
            >
              <XCircle /> {status === "DRAFT" ? "Delete" : "Cancel"}
            </Button>
          </>
        ) : null}
        {canManage && status === "ACTIVE" ? (
          <>
            <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => regenerateSessionsAction({ contractId }), { success: (d) => `${d.created} session(s) added${d.skipped ? `, ${d.skipped} skipped` : ""}` })}>
              <CalendarPlus /> Top up sessions
            </Button>
            <Button size="sm" variant="outline" disabled={pending} onClick={() => window.confirm("Mark the programme as completed? Future sessions are cancelled.") && act("complete")}>
              <CheckCircle2 /> Complete
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={pending}
              onClick={() => {
                const reason = window.prompt("Terminate early — reason?")?.trim();
                if (reason) act("terminate", { reason });
              }}
            >
              <XCircle /> Terminate
            </Button>
          </>
        ) : null}
        {canBill && (status === "ACTIVE" || status === "COMPLETED" || status === "TERMINATED") ? (
          <Button
            size="sm"
            variant="outline"
            disabled={pending}
            onClick={() => run(() => generateContractInvoicesAction({ contractId }), { success: (d) => (d.created.length ? `Issued ${d.created.join(", ")}` : "Nothing due yet") })}
          >
            {pending ? <Loader2 className="animate-spin" /> : <ReceiptText />} Bill due periods
          </Button>
        ) : null}
      </div>
      {activating ? (
        <form
          className="grid gap-2 rounded-md border p-3 sm:grid-cols-[10rem_1fr_auto] sm:items-end"
          onSubmit={(e) => {
            e.preventDefault();
            const fd = new FormData(e.currentTarget);
            act("activate", { signedAt: String(fd.get("signedAt") ?? ""), signedByName: String(fd.get("signedByName") ?? "") });
            setActivating(false);
          }}
        >
          <Field label="Signed on" htmlFor="sg-date">
            <Input type="date" name="signedAt" defaultValue={today} {...fieldA11y("sg-date")} />
          </Field>
          <Field label="Signed by (school)" htmlFor="sg-name">
            <Input name="signedByName" placeholder="Drs. Budi, Kepala Sekolah" {...fieldA11y("sg-name")} />
          </Field>
          <Button type="submit" disabled={pending}>
            Activate &amp; schedule classes
          </Button>
        </form>
      ) : null}
    </div>
  );
}

/** Paste the school's list: one pupil per line — "Name; Class; YYYY-MM-DD" (class and birth date optional). */
export function RosterImport({ contractId, today, free }: { contractId: string; today: string; free: number }) {
  const { pending, run } = useRunner();
  const [text, setText] = useState("");
  const [startDate, setStartDate] = useState(today);
  const students = useMemo(
    () =>
      text
        .split(/\r?\n/)
        .map((l) => l.split(/[;\t,]/).map((p) => p.trim()))
        .filter((p) => p[0] && p[0].length >= 2 && !/^(nama|name)$/i.test(p[0]))
        .map(([fullName, gradeLevel, dob]) => ({ fullName: fullName!, gradeLevel: gradeLevel || undefined, dateOfBirth: dob && /^\d{4}-\d{2}-\d{2}$/.test(dob) ? dob : undefined })),
    [text],
  );
  return (
    <div className="grid gap-2">
      <Textarea
        rows={5}
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={"Aisyah Putri; 4A\nBima Prasetyo; 5B; 2015-03-12\n…"}
        aria-label="Pupils, one per line"
      />
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span className={students.length > free ? "text-destructive" : "text-muted-foreground"}>
          {students.length} pupil(s) · {free} place(s) free
        </span>
        <div className="flex items-center gap-2">
          <Input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} aria-label="Joins from" className="w-40" />
          <Button
            size="sm"
            disabled={pending || students.length === 0}
            onClick={() =>
              run(() => addRosterAction({ contractId, startDate, students }), {
                success: (d) => `${d.enrolled} enrolled (${d.created} new pupil records)${d.already ? `, ${d.already} already on the roster` : ""}`,
                onOk: () => setText(""),
              })
            }
          >
            {pending ? <Loader2 className="animate-spin" /> : <UserPlus />} Add to roster
          </Button>
        </div>
      </div>
    </div>
  );
}

export function WithdrawButton({ enrollmentId, name, today }: { enrollmentId: string; name: string; today: string }) {
  const { pending, run } = useRunner();
  return (
    <Button
      size="sm"
      variant="ghost"
      disabled={pending}
      onClick={() => {
        const reason = window.prompt(`Remove ${name} from the roster? Reason:`)?.trim();
        if (reason && reason.length >= 3) run(() => withdrawRosterAction({ enrollmentId, reason, endDate: today }), { success: `${name} removed` });
      }}
    >
      Remove
    </Button>
  );
}
