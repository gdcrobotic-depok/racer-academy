import Link from "next/link";
import { Award, CheckCircle2, Mail, MessageCircle, Package } from "lucide-react";
import {
  ATTENDANCE_LABEL,
  BADGE_TIER_LABEL,
  ENROLLMENT_STATUS_LABEL,
  PROGRESS_LABEL,
  SKILL_CATEGORY_LABEL,
  scheduleSummary,
  type AttendanceStatusValue,
  type ProgressStatusValue,
  type SkillCategoryValue,
} from "@/lib/constants/operations";
import type { StudentProfileData } from "@/lib/services/people/student-profile.loader";
import { formatDateTime, formatShortDate } from "@/lib/utils/dates";
import { whatsappLink } from "@/lib/utils/phone";
import { Badge, type BadgeVariant } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { InviteGuardianButton } from "./invite-guardian-button";
import { AwardBadgeForm, LessonStatusSelect, MilestoneVerifyButton, RecordProjectForm } from "./lms-controls";
import { StudentBilling, type StudentBillingProps } from "./student-billing";

const ATTENDANCE_TONE: Record<AttendanceStatusValue, BadgeVariant> = {
  PRESENT: "success",
  LATE: "warning",
  ABSENT: "destructive",
  EXCUSED: "outline",
};

function age(dob: Date | null): number | null {
  if (!dob) return null;
  const now = new Date();
  let years = now.getUTCFullYear() - dob.getUTCFullYear();
  const m = now.getUTCMonth() - dob.getUTCMonth();
  if (m < 0 || (m === 0 && now.getUTCDate() < dob.getUTCDate())) years -= 1;
  return years;
}

/**
 * Student profile shared by the back office (/students/[id]) and the teacher area
 * (/teach/students/[id]). `canTeach` unlocks LMS controls; `canManage` unlocks portal
 * invites and links into class management.
 */
export function StudentProfile({
  data,
  canTeach,
  canManage,
  billing,
}: {
  data: StudentProfileData;
  canTeach: boolean;
  canManage: boolean;
  /** Present only for users with billing:read. */
  billing?: StudentBillingProps;
}) {
  const { student, progress, awardableBadges } = data;
  const tz = student.branch.timezone;
  const years = age(student.dateOfBirth);

  const counted = student.attendance.filter((a) => a.status !== "EXCUSED");
  const attended = counted.filter((a) => a.status === "PRESENT" || a.status === "LATE").length;
  const rate = counted.length ? Math.round((attended / counted.length) * 100) : null;

  const badgesByCategory = new Map<string, number>();
  for (const b of student.badges) badgesByCategory.set(b.badge.category, (badgesByCategory.get(b.badge.category) ?? 0) + 1);

  return (
    <>
      <div className="mb-6 flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-bold tracking-tight">{student.fullName}</h1>
          <Badge variant={student.status === "ACTIVE" ? "success" : "outline"} className="capitalize">
            {student.status.toLowerCase()}
          </Badge>
        </div>
        <p className="text-sm text-muted-foreground">
          {student.studentCode} · {student.branch.name}
          {years !== null ? ` · ${years} years` : ""}
          {student.schoolName ? ` · ${student.schoolName}` : ""}
          {student.gradeLevel ? ` (${student.gradeLevel})` : ""}
        </p>
        {student.medicalNotes ? (
          <p className="w-fit rounded-md bg-warning/15 px-3 py-1.5 text-sm">⚕ {student.medicalNotes}</p>
        ) : null}
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_1.5fr]">
        <div className="grid content-start gap-6">
          <Card>
            <CardHeader>
              <CardTitle>Guardians</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-4">
              {student.guardians.map(({ guardian, relationship, isPrimary }) => (
                <div key={guardian.id} className="grid gap-1 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{guardian.fullName}</span>
                    <span className="text-muted-foreground capitalize">· {relationship.toLowerCase()}</span>
                    {isPrimary ? <Badge variant="secondary">Primary</Badge> : null}
                    {guardian.userId ? <Badge variant="success">Portal</Badge> : null}
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-muted-foreground">
                    <a href={whatsappLink(guardian.phone)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 hover:text-foreground">
                      <MessageCircle className="size-3.5" /> {guardian.phone}
                    </a>
                    {guardian.email ? (
                      <a href={`mailto:${guardian.email}`} className="inline-flex items-center gap-1 hover:text-foreground">
                        <Mail className="size-3.5" /> {guardian.email}
                      </a>
                    ) : null}
                  </div>
                  {canManage && !guardian.userId ? (
                    <InviteGuardianButton guardianId={guardian.id} disabled={!guardian.email} />
                  ) : null}
                </div>
              ))}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Classes</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-3 text-sm">
              {student.enrollments.length === 0 ? <p className="text-muted-foreground">Not enrolled in a class yet.</p> : null}
              {student.enrollments.map((e) => (
                <div key={e.id} className="flex items-start justify-between gap-3">
                  <div>
                    {canManage ? (
                      <Link href={`/classes/${e.batch.id}`} className="font-medium hover:underline">
                        {e.batch.course.name}
                      </Link>
                    ) : (
                      <span className="font-medium">{e.batch.course.name}</span>
                    )}
                    <p className="text-muted-foreground">
                      {e.batch.code} · {scheduleSummary(e.batch.schedules) || "no schedule"}
                    </p>
                  </div>
                  <Badge variant={e.status === "ACTIVE" ? "success" : "outline"}>{ENROLLMENT_STATUS_LABEL[e.status]}</Badge>
                </div>
              ))}
              {student.kitAssignments.map((k) => (
                <p key={k.id} className="flex items-center gap-2 text-muted-foreground">
                  <Package className="size-4" /> {k.kit.kitType.name} · {k.kit.serialNumber}
                </p>
              ))}
            </CardContent>
          </Card>

          {billing ? <StudentBilling student={student} billing={billing} /> : null}

          <Card>
            <CardHeader>
              <CardTitle>Attendance</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-3 text-sm">
              <p>
                <span className="text-3xl font-bold tabular-nums">{rate === null ? "—" : `${rate}%`}</span>
                <span className="ml-2 text-muted-foreground">over the last {counted.length} sessions</span>
              </p>
              <ul className="grid gap-1.5">
                {student.attendance.slice(0, 10).map((a) => (
                  <li key={a.id} className="flex items-center justify-between gap-2">
                    <span className="text-muted-foreground">
                      {formatShortDate(a.session.startsAt, tz, "en-GB")} · {a.session.batch.code}
                    </span>
                    <Badge variant={ATTENDANCE_TONE[a.status]}>{ATTENDANCE_LABEL[a.status]}</Badge>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        </div>

        <div className="grid content-start gap-6">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Award className="size-5 text-primary" /> Badges
              </CardTitle>
            </CardHeader>
            <CardContent className="grid gap-4">
              {student.badges.length === 0 ? <p className="text-sm text-muted-foreground">No badges yet.</p> : null}
              <ul className="grid gap-2 sm:grid-cols-2">
                {student.badges.map((b) => (
                  <li key={b.id} className="flex items-center gap-3 rounded-lg border p-3 text-sm">
                    <span className="grid size-9 shrink-0 place-items-center rounded-full bg-accent text-accent-foreground">
                      <Award className="size-4" />
                    </span>
                    <div className="min-w-0">
                      <p className="truncate font-medium">{b.badge.name}</p>
                      <p className="text-xs text-muted-foreground">
                        {SKILL_CATEGORY_LABEL[b.badge.category as SkillCategoryValue]} · {BADGE_TIER_LABEL[b.badge.tier]} ·{" "}
                        {formatShortDate(b.awardedAt, tz, "en-GB")}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
              {badgesByCategory.size > 0 ? (
                <p className="text-xs text-muted-foreground">
                  {[...badgesByCategory.entries()]
                    .map(([c, n]) => `${SKILL_CATEGORY_LABEL[c as SkillCategoryValue]}: ${n}`)
                    .join(" · ")}
                </p>
              ) : null}
              {canTeach && awardableBadges.length > 0 ? (
                <AwardBadgeForm studentId={student.id} badges={awardableBadges} />
              ) : null}
            </CardContent>
          </Card>

          {progress.map((course) => (
            <Card key={course.id}>
              <CardHeader>
                <CardTitle>{course.name}</CardTitle>
              </CardHeader>
              <CardContent className="grid gap-5">
                <div className="grid gap-2">
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">Lessons completed</span>
                    <span className="font-medium tabular-nums">
                      {course.completed}/{course.lessons.length}
                    </span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuemin={0} aria-valuemax={course.lessons.length} aria-valuenow={course.completed}>
                    <div
                      className="h-full rounded-full bg-primary transition-all"
                      style={{ width: `${course.lessons.length ? (course.completed / course.lessons.length) * 100 : 0}%` }}
                    />
                  </div>
                </div>

                <details className="group">
                  <summary className="cursor-pointer text-sm font-medium">Lessons</summary>
                  <ul className="mt-3 grid gap-2 text-sm">
                    {course.lessons.map((l) => (
                      <li key={l.id} className="flex items-center justify-between gap-3">
                        <span className="min-w-0 truncate">
                          <span className="text-muted-foreground">{l.module} · </span>
                          {l.title}
                        </span>
                        {canTeach ? (
                          <LessonStatusSelect studentId={student.id} lessonId={l.id} status={l.status as ProgressStatusValue} />
                        ) : (
                          <span className="shrink-0 text-xs text-muted-foreground">
                            {PROGRESS_LABEL[l.status as ProgressStatusValue]}
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                </details>

                {course.milestones.length > 0 ? (
                  <div className="grid gap-2">
                    <p className="text-sm font-medium">Milestones</p>
                    <ul className="grid gap-2 text-sm">
                      {course.milestones.map((m) => (
                        <li key={m.id} className="flex items-center justify-between gap-3">
                          <span className="flex items-center gap-2">
                            <CheckCircle2 className={m.achievedAt ? "size-4 text-success" : "size-4 text-muted-foreground/40"} />
                            {m.title}
                          </span>
                          {m.achievedAt ? (
                            <span className="text-xs text-muted-foreground">{formatShortDate(m.achievedAt, tz, "en-GB")}</span>
                          ) : canTeach ? (
                            <MilestoneVerifyButton studentId={student.id} milestoneId={m.id} />
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                {canTeach && course.projects.length > 0 ? (
                  <RecordProjectForm studentId={student.id} projects={course.projects} />
                ) : null}
              </CardContent>
            </Card>
          ))}

          {student.submissions.length > 0 ? (
            <Card>
              <CardHeader>
                <CardTitle>Projects</CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="divide-y text-sm">
                  {student.submissions.map((s) => (
                    <li key={s.id} className="grid gap-1 py-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium">
                          {s.project.title}
                          {s.attempt > 1 ? <span className="text-muted-foreground"> · attempt {s.attempt}</span> : null}
                        </span>
                        <span className="tabular-nums">
                          {s.score ?? "—"}/{s.project.maxScore}
                        </span>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {SKILL_CATEGORY_LABEL[s.project.skillCategory as SkillCategoryValue]} ·{" "}
                        {PROGRESS_LABEL[s.status as ProgressStatusValue]} · {formatDateTime(s.submittedAt, tz, "en-GB")}
                      </p>
                      {s.feedback ? <p className="text-muted-foreground">“{s.feedback}”</p> : null}
                      {s.workUrl ? (
                        <a href={s.workUrl} target="_blank" rel="noopener noreferrer" className="w-fit text-primary hover:underline">
                          View work
                        </a>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          ) : null}
        </div>
      </div>
    </>
  );
}
