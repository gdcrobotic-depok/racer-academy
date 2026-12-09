"use client";

import { useState, useTransition } from "react";
import { CalendarClock, CheckCircle2, Loader2, UserX, XCircle } from "lucide-react";
import { toast } from "sonner";
import { cancelTrialAction, recordTrialOutcomeAction, rescheduleTrialAction } from "@/lib/actions/trial.actions";
import { SKILL_ASSESSMENT_KEYS, SKILL_ASSESSMENT_LABEL } from "@/lib/constants/crm";
import type { ActionResult } from "@/lib/utils/action-result";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import type { SlotOption } from "./staff-book-trial";

type Mode = "idle" | "attended" | "cancel" | "reschedule";
type Skills = Record<(typeof SKILL_ASSESSMENT_KEYS)[number], number>;

interface Props {
  bookingId: string;
  canManage: boolean;
  canRecordOutcome: boolean;
  slots: SlotOption[];
  courses: { id: string; name: string }[];
}

export function TrialBookingActions({ bookingId, canManage, canRecordOutcome, slots, courses }: Props) {
  const [mode, setMode] = useState<Mode>("idle");
  const [pending, startTransition] = useTransition();
  const [feedback, setFeedback] = useState("");
  const [reason, setReason] = useState("");
  const [newSlotId, setNewSlotId] = useState("");
  const [recommendedCourseId, setRecommendedCourseId] = useState("");
  const [skills, setSkills] = useState<Skills>({ logic: 3, creativity: 3, focus: 3, motorSkills: 3 });

  const run = (fn: () => Promise<ActionResult>, success: string) =>
    startTransition(async () => {
      const result = await fn();
      if (!result.ok) {
        const firstField = Object.values(result.error.fieldErrors ?? {}).find((m) => m?.[0])?.[0];
        toast.error(firstField ?? result.error.message);
        return;
      }
      toast.success(success);
      setMode("idle");
    });

  if (mode === "idle") {
    return (
      <div className="flex flex-wrap gap-2 pt-1">
        {canRecordOutcome ? (
          <>
            <Button size="sm" onClick={() => setMode("attended")}>
              <CheckCircle2 /> Attended
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={pending}
              onClick={() => run(() => recordTrialOutcomeAction({ bookingId, attended: false }), "Marked as no-show")}
            >
              <UserX /> No-show
            </Button>
          </>
        ) : null}
        {canManage ? (
          <>
            <Button size="sm" variant="outline" onClick={() => setMode("reschedule")}>
              <CalendarClock /> Reschedule
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setMode("cancel")}>
              <XCircle /> Cancel
            </Button>
          </>
        ) : null}
      </div>
    );
  }

  const footer = (onConfirm: () => void, label: string, disabled = false, destructive = false) => (
    <div className="flex justify-end gap-2">
      <Button size="sm" variant="ghost" onClick={() => setMode("idle")}>
        Back
      </Button>
      <Button size="sm" variant={destructive ? "destructive" : "default"} disabled={pending || disabled} onClick={onConfirm}>
        {pending ? <Loader2 className="animate-spin" /> : null} {label}
      </Button>
    </div>
  );

  if (mode === "attended") {
    return (
      <div className="grid gap-3 rounded-md bg-muted/50 p-3">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {SKILL_ASSESSMENT_KEYS.map((key) => (
            <label key={key} className="grid gap-1 text-xs">
              {SKILL_ASSESSMENT_LABEL[key]}
              <NativeSelect
                value={skills[key]}
                onChange={(e) => setSkills((s) => ({ ...s, [key]: Number(e.target.value) }))}
              >
                {[1, 2, 3, 4, 5].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </NativeSelect>
            </label>
          ))}
        </div>
        <Textarea
          value={feedback}
          onChange={(e) => setFeedback(e.target.value)}
          placeholder="Feedback for the parent (sent in the follow-up message)"
          rows={3}
          aria-label="Teacher feedback"
        />
        <NativeSelect
          value={recommendedCourseId}
          onChange={(e) => setRecommendedCourseId(e.target.value)}
          aria-label="Recommended course"
        >
          <option value="">Recommended course…</option>
          {courses.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </NativeSelect>
        {footer(
          () =>
            run(
              () =>
                recordTrialOutcomeAction({
                  bookingId,
                  attended: true,
                  feedback,
                  recommendedCourseId,
                  skillAssessment: skills,
                }),
              "Trial recorded — follow-up queued",
            ),
          "Save outcome",
        )}
      </div>
    );
  }

  if (mode === "reschedule") {
    return (
      <div className="grid gap-3 rounded-md bg-muted/50 p-3">
        <NativeSelect value={newSlotId} onChange={(e) => setNewSlotId(e.target.value)} aria-label="New slot">
          <option value="">Choose a new slot…</option>
          {slots.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </NativeSelect>
        {footer(
          () => run(() => rescheduleTrialAction({ bookingId, newSlotId }), "Trial rescheduled — parent notified"),
          "Move trial",
          !newSlotId,
        )}
      </div>
    );
  }

  return (
    <div className="grid gap-3 rounded-md bg-muted/50 p-3">
      <Textarea
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        placeholder="Reason for cancelling"
        rows={2}
        aria-label="Cancellation reason"
      />
      {footer(() => run(() => cancelTrialAction({ bookingId, reason }), "Trial cancelled"), "Cancel trial", false, true)}
    </div>
  );
}
