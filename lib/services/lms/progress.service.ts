import "server-only";
import type { Db } from "@/lib/db/prisma";
import type { ProgressStatusValue } from "@/lib/constants/operations";
import { Errors } from "@/lib/utils/errors";
import type { RecordProjectInput } from "@/lib/validations/lms";

export async function setLessonProgress(
  db: Db,
  input: { studentId: string; lessonId: string; status: ProgressStatusValue; note?: string },
) {
  const completedAt = input.status === "COMPLETED" ? new Date() : null;
  await db.lessonProgress.upsert({
    where: { studentId_lessonId: { studentId: input.studentId, lessonId: input.lessonId } },
    create: { studentId: input.studentId, lessonId: input.lessonId, status: input.status, teacherNote: input.note, completedAt },
    update: { status: input.status, teacherNote: input.note, completedAt },
  });
}

/** A reviewed project result entered by the teacher (each entry is a new attempt). */
export async function recordProject(db: Db, input: RecordProjectInput & { reviewerId: string }) {
  const project = await db.project.findFirst({
    where: { id: input.projectId, isActive: true },
    select: { maxScore: true },
  });
  if (!project) throw Errors.notFound("Project");
  if (input.score > project.maxScore) {
    throw Errors.validation(`Score cannot exceed ${project.maxScore}`, { score: [`Max ${project.maxScore}`] });
  }

  const last = await db.projectSubmission.findFirst({
    where: { projectId: input.projectId, studentId: input.studentId },
    orderBy: { attempt: "desc" },
    select: { attempt: true },
  });
  const now = new Date();

  return db.projectSubmission.create({
    data: {
      projectId: input.projectId,
      studentId: input.studentId,
      attempt: (last?.attempt ?? 0) + 1,
      status: input.status,
      score: input.score,
      workUrl: input.workUrl || null,
      feedback: input.feedback || null,
      reviewedById: input.reviewerId,
      submittedAt: now,
      reviewedAt: now,
    },
    select: { id: true },
  });
}

export async function verifyMilestone(db: Db, input: { studentId: string; milestoneId: string; verifierId: string }) {
  await db.studentMilestone.upsert({
    where: { studentId_milestoneId: { studentId: input.studentId, milestoneId: input.milestoneId } },
    create: { studentId: input.studentId, milestoneId: input.milestoneId, verifiedById: input.verifierId },
    update: {},
  });
}
