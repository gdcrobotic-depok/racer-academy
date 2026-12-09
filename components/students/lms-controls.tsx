"use client";

import { useState, useTransition } from "react";
import { Award, Check, Loader2 } from "lucide-react";
import { toast } from "sonner";
import {
  awardBadgeAction,
  recordProjectAction,
  setLessonProgressAction,
  verifyMilestoneAction,
} from "@/lib/actions/lms.actions";
import {
  BADGE_TIER_LABEL,
  PROGRESS_LABEL,
  PROGRESS_STATUSES,
  SKILL_CATEGORY_LABEL,
  type ProgressStatusValue,
  type SkillCategoryValue,
} from "@/lib/constants/operations";
import type { ActionResult } from "@/lib/utils/action-result";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";

type LmsResult = ActionResult<{ badgesAwarded: string[] }>;

/** Common toast handling, including "new badge unlocked" from rule evaluation. */
function useLmsAction() {
  const [pending, startTransition] = useTransition();
  const run = (fn: () => Promise<LmsResult>, success?: string, onDone?: () => void) =>
    startTransition(async () => {
      const result = await fn();
      if (!result.ok) {
        const field = Object.values(result.error.fieldErrors ?? {}).find((m) => m?.[0])?.[0];
        toast.error(field ?? result.error.message);
        return;
      }
      if (success) toast.success(success);
      for (const name of result.data.badgesAwarded) toast.success(`Badge unlocked: ${name}`, { icon: "🏅" });
      onDone?.();
    });
  return { pending, run };
}

export function LessonStatusSelect({
  studentId,
  lessonId,
  status,
}: {
  studentId: string;
  lessonId: string;
  status: ProgressStatusValue;
}) {
  const { pending, run } = useLmsAction();
  return (
    <div className="w-36 shrink-0">
      <NativeSelect
        aria-label="Lesson progress"
        value={status}
        disabled={pending}
        className="h-8 text-xs"
        onChange={(e) =>
          run(() =>
            setLessonProgressAction({ studentId, lessonId, status: e.target.value as ProgressStatusValue }),
          )
        }
      >
        {PROGRESS_STATUSES.map((s) => (
          <option key={s} value={s}>
            {PROGRESS_LABEL[s]}
          </option>
        ))}
      </NativeSelect>
    </div>
  );
}

export function MilestoneVerifyButton({ studentId, milestoneId }: { studentId: string; milestoneId: string }) {
  const { pending, run } = useLmsAction();
  return (
    <Button
      size="sm"
      variant="outline"
      disabled={pending}
      onClick={() => run(() => verifyMilestoneAction({ studentId, milestoneId }), "Milestone verified")}
    >
      {pending ? <Loader2 className="animate-spin" /> : <Check />} Verify
    </Button>
  );
}

export function RecordProjectForm({
  studentId,
  projects,
}: {
  studentId: string;
  projects: { id: string; title: string; skillCategory: string; maxScore: number }[];
}) {
  const { pending, run } = useLmsAction();
  const [open, setOpen] = useState(false);
  const [projectId, setProjectId] = useState("");
  const [score, setScore] = useState("");
  const [status, setStatus] = useState<"COMPLETED" | "NEEDS_REVISION">("COMPLETED");
  const [workUrl, setWorkUrl] = useState("");
  const [feedback, setFeedback] = useState("");
  const project = projects.find((p) => p.id === projectId);

  if (!open) {
    return (
      <Button size="sm" variant="outline" className="justify-self-start" onClick={() => setOpen(true)}>
        Record project result
      </Button>
    );
  }

  const reset = () => {
    setOpen(false);
    setProjectId("");
    setScore("");
    setWorkUrl("");
    setFeedback("");
  };

  return (
    <div className="grid gap-3 rounded-lg border bg-muted/30 p-3">
      <NativeSelect value={projectId} onChange={(e) => setProjectId(e.target.value)} aria-label="Project">
        <option value="">Choose a project…</option>
        {projects.map((p) => (
          <option key={p.id} value={p.id}>
            {p.title} · {SKILL_CATEGORY_LABEL[p.skillCategory as SkillCategoryValue]}
          </option>
        ))}
      </NativeSelect>
      <div className="grid grid-cols-2 gap-3">
        <Input
          type="number"
          min={0}
          max={project?.maxScore}
          placeholder={project ? `Score / ${project.maxScore}` : "Score"}
          value={score}
          onChange={(e) => setScore(e.target.value)}
          aria-label="Score"
        />
        <NativeSelect value={status} onChange={(e) => setStatus(e.target.value as typeof status)} aria-label="Result">
          <option value="COMPLETED">Completed</option>
          <option value="NEEDS_REVISION">Needs revision</option>
        </NativeSelect>
      </div>
      <Input
        type="url"
        placeholder="Link to work (Scratch, GitHub, video) — optional"
        value={workUrl}
        onChange={(e) => setWorkUrl(e.target.value)}
        aria-label="Work link"
      />
      <Textarea rows={2} placeholder="Feedback" value={feedback} onChange={(e) => setFeedback(e.target.value)} aria-label="Feedback" />
      <div className="flex justify-end gap-2">
        <Button size="sm" variant="ghost" onClick={reset}>
          Cancel
        </Button>
        <Button
          size="sm"
          disabled={pending || !projectId || score === ""}
          onClick={() =>
            run(
              () =>
                recordProjectAction({ studentId, projectId, score: Number(score), status, workUrl, feedback }),
              "Project recorded",
              reset,
            )
          }
        >
          {pending ? <Loader2 className="animate-spin" /> : null} Save
        </Button>
      </div>
    </div>
  );
}

export function AwardBadgeForm({
  studentId,
  badges,
}: {
  studentId: string;
  badges: { id: string; name: string; category: string; tier: string }[];
}) {
  const { pending, run } = useLmsAction();
  const [badgeId, setBadgeId] = useState("");
  const [note, setNote] = useState("");

  return (
    <div className="grid gap-2 border-t pt-4 sm:grid-cols-[1fr_1fr_auto]">
      <NativeSelect value={badgeId} onChange={(e) => setBadgeId(e.target.value)} aria-label="Badge to award">
        <option value="">Award a badge…</option>
        {badges.map((b) => (
          <option key={b.id} value={b.id}>
            {b.name} ({BADGE_TIER_LABEL[b.tier]}, {SKILL_CATEGORY_LABEL[b.category as SkillCategoryValue]})
          </option>
        ))}
      </NativeSelect>
      <Input placeholder="Why? (optional)" value={note} onChange={(e) => setNote(e.target.value)} aria-label="Award note" />
      <Button
        disabled={pending || !badgeId}
        onClick={() =>
          run(() => awardBadgeAction({ studentId, badgeId, note }), "Badge awarded — parent notified", () => {
            setBadgeId("");
            setNote("");
          })
        }
      >
        {pending ? <Loader2 className="animate-spin" /> : <Award />} Award
      </Button>
    </div>
  );
}
