"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth/guards";
import { hasPermission } from "@/lib/auth/permissions";
import type { AuthUser } from "@/lib/auth/session";
import type { Db } from "@/lib/db/prisma";
import { withRLS } from "@/lib/db/with-rls";
import { awardBadge, evaluateBadges, notifyBadgeAwards } from "@/lib/services/lms/badge.service";
import { recordProject, setLessonProgress, verifyMilestone } from "@/lib/services/lms/progress.service";
import { getStudentBranchId, teacherTeachesStudent } from "@/lib/services/people/student.service";
import { runAction, type ActionResult } from "@/lib/utils/action-result";
import { Errors } from "@/lib/utils/errors";
import {
  awardBadgeSchema,
  lessonProgressSchema,
  recordProjectSchema,
  verifyMilestoneSchema,
} from "@/lib/validations/lms";

/** Managers of the student's branch, or a teacher who teaches the student. */
async function assertCanTeachStudent(tx: Db, user: AuthUser, studentId: string) {
  const branchId = await getStudentBranchId(tx, studentId);
  if (hasPermission(user.roles, "students:write", branchId)) return;
  if (user.teacherId && (await teacherTeachesStudent(tx, user.teacherId, studentId))) return;
  throw Errors.forbidden();
}

function revalidateStudent(studentId: string) {
  revalidatePath(`/students/${studentId}`);
  revalidatePath(`/teach/students/${studentId}`);
  revalidatePath("/portal");
}

/** Wraps an LMS write: authorise, write, re-evaluate rule badges, notify — one transaction. */
async function lmsWrite(studentId: string, write: (tx: Db, user: AuthUser) => Promise<void>) {
  const user = await requireUser();
  const awarded = await withRLS(user, async (tx) => {
    await assertCanTeachStudent(tx, user, studentId);
    await write(tx, user);
    const awards = await evaluateBadges(tx, [studentId]);
    await notifyBadgeAwards(tx, awards);
    return awards.map((a) => a.badgeName);
  });
  revalidateStudent(studentId);
  return { badgesAwarded: awarded };
}

export async function setLessonProgressAction(input: unknown): Promise<ActionResult<{ badgesAwarded: string[] }>> {
  return runAction(async () => {
    const data = lessonProgressSchema.parse(input);
    return lmsWrite(data.studentId, (tx) => setLessonProgress(tx, data));
  });
}

export async function recordProjectAction(input: unknown): Promise<ActionResult<{ badgesAwarded: string[] }>> {
  return runAction(async () => {
    const data = recordProjectSchema.parse(input);
    return lmsWrite(data.studentId, async (tx, user) => {
      await recordProject(tx, { ...data, reviewerId: user.id });
    });
  });
}

export async function verifyMilestoneAction(input: unknown): Promise<ActionResult<{ badgesAwarded: string[] }>> {
  return runAction(async () => {
    const data = verifyMilestoneSchema.parse(input);
    return lmsWrite(data.studentId, (tx, user) => verifyMilestone(tx, { ...data, verifierId: user.id }));
  });
}

export async function awardBadgeAction(input: unknown): Promise<ActionResult<{ badgesAwarded: string[] }>> {
  return runAction(async () => {
    const data = awardBadgeSchema.parse(input);
    return lmsWrite(data.studentId, async (tx, user) => {
      const award = await awardBadge(tx, { ...data, awardedById: user.id });
      await notifyBadgeAwards(tx, [award]);
    });
  });
}
