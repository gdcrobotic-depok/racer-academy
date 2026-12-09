"use server";

import { prisma } from "@/lib/db/prisma";
import {
  getSessionAccess,
  getSessionView,
  listTeacherSessions,
  markAttendance,
  type SessionView,
} from "@/lib/services/operations/attendance.service";
import { verifyKioskLogin } from "@/lib/services/operations/teacher-pin.service";
import { runAction, type ActionResult } from "@/lib/utils/action-result";
import { signToken, verifyToken } from "@/lib/utils/crypto";
import { addDaysToKey, dateKeyInZone, zonedTimeToUtc } from "@/lib/utils/dates";
import { AppError, Errors } from "@/lib/utils/errors";
import { enforceRateLimit } from "@/lib/utils/rate-limit";
import { getClientIp } from "@/lib/utils/request";
import { kioskLoginSchema, kioskMarkSchema } from "@/lib/validations/attendance";

/**
 * Lab kiosk (shared tablet, nobody signed in). A teacher unlocks it with employee code +
 * PIN and gets a 15-minute kiosk token scoped to themself and the branch. Every mark is
 * re-checked against that scope and today's date. Runs on the service connection.
 */

const KIOSK_PURPOSE = "kiosk";
const KIOSK_TTL_SECONDS = 15 * 60;

interface KioskTokenPayload {
  tid: string; // teacher id
  bid: string; // branch id
  tz: string;
}

export interface KioskState {
  kioskToken: string;
  teacherName: string;
  branchName: string;
  expiresAt: string;
  sessions: SessionView[];
}

async function todaysSessions(teacherId: string, branchId: string, tz: string): Promise<SessionView[]> {
  const today = dateKeyInZone(new Date(), tz);
  const list = await listTeacherSessions(prisma, {
    teacherId,
    branchId,
    from: zonedTimeToUtc(today, 0, tz),
    to: zonedTimeToUtc(addDaysToKey(today, 1), 0, tz),
  });
  const views = await Promise.all(list.map((s) => getSessionView(prisma, s.id)));
  return views.filter((v): v is SessionView => v !== null);
}

function readKioskToken(token: string): KioskTokenPayload {
  const payload = verifyToken<KioskTokenPayload>(KIOSK_PURPOSE, token);
  if (!payload) throw new AppError("UNAUTHORIZED", "Kiosk session expired. Enter your PIN again.");
  return payload;
}

export async function kioskLoginAction(input: unknown): Promise<ActionResult<KioskState>> {
  return runAction(async () => {
    const data = kioskLoginSchema.parse(input);
    const ip = await getClientIp();
    await enforceRateLimit(`kiosk:ip:${ip}`, 20, 600);
    await enforceRateLimit(`kiosk:emp:${data.employeeCode.toUpperCase()}`, 8, 900);

    const teacher = await verifyKioskLogin(data);
    const kioskToken = signToken<KioskTokenPayload>(
      KIOSK_PURPOSE,
      { tid: teacher.teacherId, bid: teacher.branchId, tz: teacher.timezone },
      KIOSK_TTL_SECONDS,
    );

    return {
      kioskToken,
      teacherName: teacher.teacherName,
      branchName: teacher.branchName,
      expiresAt: new Date(Date.now() + KIOSK_TTL_SECONDS * 1000).toISOString(),
      sessions: await todaysSessions(teacher.teacherId, teacher.branchId, teacher.timezone),
    };
  });
}

export async function kioskMarkAction(input: unknown): Promise<ActionResult<SessionView>> {
  return runAction(async () => {
    const data = kioskMarkSchema.parse(input);
    const scope = readKioskToken(data.kioskToken);

    const access = await getSessionAccess(prisma, data.sessionId);
    if (access.teacherId !== scope.tid || access.branchId !== scope.bid) throw Errors.forbidden();

    const session = await prisma.classSession.findUniqueOrThrow({ where: { id: data.sessionId }, select: { startsAt: true } });
    if (dateKeyInZone(session.startsAt, scope.tz) !== dateKeyInZone(new Date(), scope.tz)) {
      throw Errors.forbidden("The kiosk can only take attendance for today's sessions.");
    }

    const teacher = await prisma.teacherProfile.findUniqueOrThrow({ where: { id: scope.tid }, select: { userId: true } });
    await prisma.$transaction((tx) =>
      markAttendance(tx, {
        sessionId: data.sessionId,
        studentId: data.studentId,
        status: data.status,
        method: "TEACHER_PIN",
        actorId: teacher.userId,
      }),
    );

    const view = await getSessionView(prisma, data.sessionId);
    if (!view) throw Errors.notFound("Session");
    return view;
  });
}
