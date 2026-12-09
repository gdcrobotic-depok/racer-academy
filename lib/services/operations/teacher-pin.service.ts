import "server-only";
import { prisma } from "@/lib/db/prisma";
import { hashSecret, verifySecret } from "@/lib/utils/secret-hash";
import { AppError } from "@/lib/utils/errors";

/**
 * Teacher PINs for the lab kiosk. Stored as scrypt hashes in columns the API role cannot
 * read, so all access goes through the service connection here.
 */
const MAX_ATTEMPTS = 5;
const LOCK_MINUTES = 15;

let dummyHash: Promise<string> | null = null;
/** Equalises timing for unknown employee codes so codes cannot be enumerated. */
function getDummyHash() {
  dummyHash ??= hashSecret("000000-dummy");
  return dummyHash;
}

export async function setTeacherPin(teacherId: string, pin: string) {
  await prisma.teacherProfile.update({
    where: { id: teacherId },
    data: { pinHash: await hashSecret(pin), pinFailedAttempts: 0, pinLockedUntil: null },
  });
}

export async function hasTeacherPin(teacherId: string): Promise<boolean> {
  const t = await prisma.teacherProfile.findUnique({ where: { id: teacherId }, select: { pinHash: true } });
  return Boolean(t?.pinHash);
}

export interface KioskTeacher {
  teacherId: string;
  teacherName: string;
  branchId: string;
  branchName: string;
  timezone: string;
}

export async function verifyKioskLogin(input: { branchCode: string; employeeCode: string; pin: string }): Promise<KioskTeacher> {
  const invalid = new AppError("UNAUTHORIZED", "Invalid employee code or PIN.");

  const [branch, teacher] = await Promise.all([
    prisma.branch.findFirst({
      where: { code: input.branchCode.toUpperCase(), isActive: true },
      select: { id: true, name: true, timezone: true },
    }),
    prisma.teacherProfile.findUnique({
      where: { employeeCode: input.employeeCode.toUpperCase() },
      select: {
        id: true,
        userId: true,
        isActive: true,
        pinHash: true,
        pinFailedAttempts: true,
        pinLockedUntil: true,
        user: { select: { fullName: true } },
      },
    }),
  ]);

  if (!branch || !teacher || !teacher.isActive || !teacher.pinHash) {
    await verifySecret(input.pin, await getDummyHash());
    throw invalid;
  }

  if (teacher.pinLockedUntil && teacher.pinLockedUntil > new Date()) {
    throw new AppError("RATE_LIMITED", "Too many wrong PINs. Try again in a few minutes.");
  }

  if (!(await verifySecret(input.pin, teacher.pinHash))) {
    const attempts = teacher.pinFailedAttempts + 1;
    const lock = attempts >= MAX_ATTEMPTS;
    await prisma.teacherProfile.update({
      where: { id: teacher.id },
      data: {
        pinFailedAttempts: lock ? 0 : attempts,
        pinLockedUntil: lock ? new Date(Date.now() + LOCK_MINUTES * 60_000) : null,
      },
    });
    throw invalid;
  }

  const teachesHere = await prisma.userRole.findFirst({
    where: { userId: teacher.userId, role: "TEACHER", branchId: branch.id },
    select: { id: true },
  });
  if (!teachesHere) throw invalid;

  if (teacher.pinFailedAttempts > 0) {
    await prisma.teacherProfile.update({ where: { id: teacher.id }, data: { pinFailedAttempts: 0 } });
  }

  return {
    teacherId: teacher.id,
    teacherName: teacher.user.fullName,
    branchId: branch.id,
    branchName: branch.name,
    timezone: branch.timezone,
  };
}
