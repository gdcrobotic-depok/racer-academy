"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth/guards";
import { hasPermission } from "@/lib/auth/permissions";
import type { AuthUser } from "@/lib/auth/session";
import { prisma, type Db } from "@/lib/db/prisma";
import { withRLS } from "@/lib/db/with-rls";
import {
  checkInWithQr,
  completeSession,
  getSessionAccess,
  issueSessionQr,
  markAttendance,
  setSessionLesson,
  startSession,
} from "@/lib/services/operations/attendance.service";
import { setTeacherPin } from "@/lib/services/operations/teacher-pin.service";
import { runAction, type ActionResult } from "@/lib/utils/action-result";
import { AppError, Errors } from "@/lib/utils/errors";
import { enforceRateLimit } from "@/lib/utils/rate-limit";
import {
  markAttendanceSchema,
  pinSchema,
  qrCheckInSchema,
  sessionIdSchema,
  setSessionLessonSchema,
} from "@/lib/validations/attendance";

/** The session's teacher (incl. a substitute) or a manager of the branch. */
function assertCanRunSession(user: AuthUser, access: { teacherId: string; branchId: string }) {
  const ownSession = user.teacherId !== null && user.teacherId === access.teacherId;
  if (!ownSession && !hasPermission(user.roles, "classes:manage", access.branchId)) throw Errors.forbidden();
}

function revalidateSession(sessionId: string, batchId: string) {
  revalidatePath(`/teach/sessions/${sessionId}`);
  revalidatePath(`/classes/${batchId}/sessions/${sessionId}`);
  revalidatePath(`/classes/${batchId}`);
  revalidatePath("/teach");
}

/** Shared shape: authenticate, authorise on the session, run under RLS. */
async function onSession<T>(rawSessionId: unknown, fn: (tx: Db, user: AuthUser) => Promise<T>) {
  const user = await requireUser();
  const { sessionId } = sessionIdSchema.parse({ sessionId: rawSessionId });
  const access = await getSessionAccess(prisma, sessionId);
  assertCanRunSession(user, access);
  const result = await withRLS(user, (tx) => fn(tx, user));
  return { result, access, sessionId };
}

export async function startSessionAction(sessionId: string): Promise<ActionResult> {
  return runAction(async () => {
    const { access } = await onSession(sessionId, (tx) => startSession(tx, sessionId));
    revalidateSession(sessionId, access.batchId);
  });
}

export async function refreshSessionQrAction(
  sessionId: string,
): Promise<ActionResult<{ svg: string; url: string; expiresAt: string }>> {
  return runAction(async () => {
    const { result } = await onSession(sessionId, (tx) => issueSessionQr(tx, sessionId));
    return result;
  });
}

export async function markAttendanceAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const data = markAttendanceSchema.parse(input);
    const { access } = await onSession(data.sessionId, (tx, user) =>
      markAttendance(tx, { ...data, method: "MANUAL", actorId: user.id }),
    );
    revalidateSession(data.sessionId, access.batchId);
  });
}

export async function setSessionLessonAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const data = setSessionLessonSchema.parse(input);
    const { access } = await onSession(data.sessionId, (tx) => setSessionLesson(tx, data.sessionId, data.lessonId));
    revalidateSession(data.sessionId, access.batchId);
  });
}

export async function completeSessionAction(
  sessionId: string,
): Promise<ActionResult<{ attended: number; absent: number; badgesAwarded: number }>> {
  return runAction(async () => {
    const { result, access } = await onSession(sessionId, (tx, user) =>
      completeSession(tx, { sessionId, actorId: user.id }),
    );
    revalidateSession(sessionId, access.batchId);
    return result;
  });
}

/**
 * Parent / student self check-in from the classroom QR. The signed token proves presence
 * in class; the family link proves who may be checked in. Runs as a system flow.
 */
export async function qrCheckInAction(
  input: unknown,
): Promise<ActionResult<{ status: string; alreadyCheckedIn: boolean; name: string }>> {
  return runAction(async () => {
    const user = await requireUser();
    const data = qrCheckInSchema.parse(input);
    await enforceRateLimit(`checkin:user:${user.id}`, 20, 600);
    return checkInWithQr({ token: data.token, studentId: data.studentId, userId: user.id });
  });
}

export async function setTeacherPinAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requireUser();
    if (!user.teacherId) throw new AppError("FORBIDDEN", "Only teachers have a kiosk PIN.");
    await enforceRateLimit(`pin-set:user:${user.id}`, 5, 3600);
    const { pin } = pinSchema.parse(input);
    await setTeacherPin(user.teacherId, pin);
  });
}
