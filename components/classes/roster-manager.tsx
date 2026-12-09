"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { Loader2, PackageCheck, PackagePlus, UserMinus, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { enrollStudentAction, withdrawEnrollmentAction } from "@/lib/actions/batch.actions";
import { assignKitAction, returnKitAction } from "@/lib/actions/kit.actions";
import { ENROLLMENT_STATUS_LABEL, KIT_RETURN_CONDITIONS } from "@/lib/constants/operations";
import type { ActionResult } from "@/lib/utils/action-result";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";

interface EnrollmentRow {
  enrollmentId: string;
  studentId: string;
  name: string;
  code: string;
  status: string;
  kit: { assignmentId: string; serial: string } | null;
}

interface Props {
  batchId: string;
  capacityLeft: number;
  defaultStartDate: string;
  kitTypeName: string | null;
  enrollments: EnrollmentRow[];
  enrollable: { id: string; fullName: string; studentCode: string }[];
  kits: { id: string; serialNumber: string }[];
}

type Panel = { kind: "kit"; row: EnrollmentRow } | { kind: "return"; row: EnrollmentRow } | { kind: "withdraw"; row: EnrollmentRow } | null;

export function RosterManager({ batchId, capacityLeft, defaultStartDate, kitTypeName, enrollments, enrollable, kits }: Props) {
  const [pending, startTransition] = useTransition();
  const [studentId, setStudentId] = useState("");
  const [startDate, setStartDate] = useState(defaultStartDate);
  const [panel, setPanel] = useState<Panel>(null);
  const [kitId, setKitId] = useState("");
  const [condition, setCondition] = useState<(typeof KIT_RETURN_CONDITIONS)[number]>("GOOD");
  const [missingParts, setMissingParts] = useState("");
  const [reason, setReason] = useState("");

  const run = (fn: () => Promise<ActionResult>, success: string, after?: () => void) =>
    startTransition(async () => {
      const result = await fn();
      if (!result.ok) {
        toast.error(Object.values(result.error.fieldErrors ?? {}).find((m) => m?.[0])?.[0] ?? result.error.message);
        return;
      }
      toast.success(success);
      setPanel(null);
      after?.();
    });

  return (
    <div className="grid gap-4">
      <div className="grid gap-2 rounded-lg border border-dashed p-3 sm:grid-cols-[1fr_10rem_auto]">
        <NativeSelect value={studentId} onChange={(e) => setStudentId(e.target.value)} aria-label="Student to enrol" disabled={capacityLeft <= 0}>
          <option value="">{capacityLeft > 0 ? `Enrol a student… (${capacityLeft} seats left)` : "Batch is full"}</option>
          {enrollable.map((s) => (
            <option key={s.id} value={s.id}>
              {s.fullName} · {s.studentCode}
            </option>
          ))}
        </NativeSelect>
        <Input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} aria-label="First class date" />
        <Button
          disabled={pending || !studentId || capacityLeft <= 0}
          onClick={() => run(() => enrollStudentAction({ batchId, studentId, startDate }), "Student enrolled", () => setStudentId(""))}
        >
          <UserPlus /> Enrol
        </Button>
      </div>

      {enrollments.length === 0 ? <p className="text-sm text-muted-foreground">No students yet.</p> : null}
      <ul className="divide-y">
        {enrollments.map((row) => (
          <li key={row.enrollmentId} className="grid gap-2 py-3 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <Link href={`/students/${row.studentId}`} className="font-medium hover:underline">
                  {row.name}
                </Link>
                <span className="ml-2 text-xs text-muted-foreground">{row.code}</span>
                {row.status !== "ACTIVE" ? (
                  <Badge variant="outline" className="ml-2">
                    {ENROLLMENT_STATUS_LABEL[row.status]}
                  </Badge>
                ) : null}
              </div>
              <div className="flex flex-wrap items-center gap-1">
                {row.kit ? (
                  <Button size="sm" variant="outline" onClick={() => setPanel({ kind: "return", row })}>
                    <PackageCheck /> {row.kit.serial}
                  </Button>
                ) : row.status === "ACTIVE" ? (
                  <Button size="sm" variant="outline" onClick={() => setPanel({ kind: "kit", row })}>
                    <PackagePlus /> Assign kit
                  </Button>
                ) : null}
                <Button size="icon" variant="ghost" aria-label={`Withdraw ${row.name}`} onClick={() => setPanel({ kind: "withdraw", row })}>
                  <UserMinus />
                </Button>
              </div>
            </div>

            {panel?.row.enrollmentId === row.enrollmentId && panel.kind === "kit" ? (
              <div className="flex flex-wrap gap-2 rounded-md bg-muted/50 p-2">
                <div className="min-w-48 flex-1">
                  <NativeSelect value={kitId} onChange={(e) => setKitId(e.target.value)} aria-label="Kit">
                    <option value="">{kits.length ? `Choose ${kitTypeName ?? "a kit"}…` : "No kits available"}</option>
                    {kits.map((k) => (
                      <option key={k.id} value={k.id}>
                        {k.serialNumber}
                      </option>
                    ))}
                  </NativeSelect>
                </div>
                <Button
                  size="sm"
                  disabled={pending || !kitId}
                  onClick={() => run(() => assignKitAction({ kitId, enrollmentId: row.enrollmentId }), "Kit assigned", () => setKitId(""))}
                >
                  {pending ? <Loader2 className="animate-spin" /> : null} Assign
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setPanel(null)}>
                  Cancel
                </Button>
              </div>
            ) : null}

            {panel?.row.enrollmentId === row.enrollmentId && panel.kind === "return" && row.kit ? (
              <div className="flex flex-wrap gap-2 rounded-md bg-muted/50 p-2">
                <div className="w-36">
                  <NativeSelect value={condition} onChange={(e) => setCondition(e.target.value as typeof condition)} aria-label="Condition">
                    {KIT_RETURN_CONDITIONS.map((c) => (
                      <option key={c} value={c}>
                        {c.charAt(0) + c.slice(1).toLowerCase()}
                      </option>
                    ))}
                  </NativeSelect>
                </div>
                <Input
                  className="min-w-48 flex-1"
                  placeholder="Missing parts (sends kit to maintenance)"
                  value={missingParts}
                  onChange={(e) => setMissingParts(e.target.value)}
                  aria-label="Missing parts"
                />
                <Button
                  size="sm"
                  disabled={pending}
                  onClick={() =>
                    run(
                      () => returnKitAction({ assignmentId: row.kit!.assignmentId, condition, missingParts }),
                      "Kit returned",
                      () => {
                        setCondition("GOOD");
                        setMissingParts("");
                      },
                    )
                  }
                >
                  {pending ? <Loader2 className="animate-spin" /> : null} Return kit
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setPanel(null)}>
                  Cancel
                </Button>
              </div>
            ) : null}

            {panel?.row.enrollmentId === row.enrollmentId && panel.kind === "withdraw" ? (
              <div className="flex flex-wrap gap-2 rounded-md bg-muted/50 p-2">
                <Input
                  className="min-w-48 flex-1"
                  placeholder="Reason for withdrawing"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  aria-label="Withdraw reason"
                />
                <Button
                  size="sm"
                  variant="destructive"
                  disabled={pending}
                  onClick={() =>
                    run(() => withdrawEnrollmentAction({ enrollmentId: row.enrollmentId, reason }), "Student withdrawn", () => setReason(""))
                  }
                >
                  Withdraw
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setPanel(null)}>
                  Cancel
                </Button>
              </div>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}
