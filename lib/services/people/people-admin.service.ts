import "server-only";
import type { Db } from "@/lib/db/prisma";
import { Errors } from "@/lib/utils/errors";
import { toE164 } from "@/lib/utils/phone";
import type { CreateStudentInput, GuardianInput, GuardianLinkInput, UpdateStudentInput } from "@/lib/validations/people";
import { nextStudentCode } from "./student.service";

/**
 * Direct maintenance of students and parents (besides lead conversion). Runs under RLS:
 * students_write / guardians_write / student_guardians_write allow managers of the branch.
 * Students are never deleted here — set them INACTIVE or GRADUATED.
 */

type BranchFilter = { branchId?: { in: string[] } };
const day = (key: string | undefined) => (key ? new Date(`${key}T00:00:00Z`) : null);

// ── Parents ─────────────────────────────────────────────────────────────────────

export async function listGuardians(db: Db, opts: { branchFilter: BranchFilter; q?: string; page: number; pageSize: number }) {
  const digits = opts.q?.replace(/\D/g, "").replace(/^0/, "");
  const where = {
    ...opts.branchFilter,
    ...(opts.q
      ? {
          OR: [
            { fullName: { contains: opts.q, mode: "insensitive" as const } },
            { email: { contains: opts.q, mode: "insensitive" as const } },
            ...(digits && digits.length >= 4 ? [{ phone: { contains: digits } }] : []),
            { students: { some: { student: { fullName: { contains: opts.q, mode: "insensitive" as const } } } } },
          ],
        }
      : {}),
  };
  const [rows, total] = await Promise.all([
    db.guardian.findMany({
      where,
      orderBy: { fullName: "asc" },
      skip: (opts.page - 1) * opts.pageSize,
      take: opts.pageSize,
      select: {
        id: true,
        fullName: true,
        phone: true,
        email: true,
        userId: true,
        branch: { select: { code: true } },
        students: {
          where: { student: { deletedAt: null } },
          select: { relationship: true, student: { select: { id: true, fullName: true, status: true } } },
        },
      },
    }),
    db.guardian.count({ where }),
  ]);
  return { rows, total };
}

export async function getGuardianDetail(db: Db, guardianId: string) {
  return db.guardian.findUnique({
    where: { id: guardianId },
    select: {
      id: true,
      branchId: true,
      fullName: true,
      phone: true,
      email: true,
      address: true,
      whatsappOptIn: true,
      emailOptIn: true,
      userId: true,
      createdAt: true,
      branch: { select: { name: true } },
      students: {
        where: { student: { deletedAt: null } },
        orderBy: { student: { fullName: "asc" } },
        select: {
          relationship: true,
          isPrimary: true,
          isBillingContact: true,
          student: { select: { id: true, fullName: true, studentCode: true, status: true } },
        },
      },
    },
  });
}

async function assertNoDuplicatePhone(db: Db, branchId: string, phone: string, exceptId?: string) {
  const clash = await db.guardian.findFirst({
    where: { branchId, phone, ...(exceptId ? { id: { not: exceptId } } : {}) },
    select: { fullName: true },
  });
  if (clash) {
    throw Errors.validation(`${clash.fullName} already uses this number in this branch`, {
      phone: ["Already registered — link the existing parent instead"],
    });
  }
}

export async function saveGuardian(db: Db, input: GuardianInput) {
  const phone = toE164(input.phone);
  const data = {
    fullName: input.fullName,
    phone,
    email: input.email ? input.email.toLowerCase() : null,
    address: input.address || null,
    whatsappOptIn: input.whatsappOptIn,
    emailOptIn: input.emailOptIn,
  };

  if (input.guardianId) {
    const current = await db.guardian.findUnique({ where: { id: input.guardianId }, select: { branchId: true, userId: true, email: true } });
    if (!current || current.branchId !== input.branchId) throw Errors.notFound("Parent");
    // The portal login is tied to the email it was invited with.
    if (current.userId && (current.email ?? "") !== (data.email ?? "")) {
      throw Errors.validation("This parent has portal access; their sign-in email can't be changed here.", { email: ["Linked to the portal login"] });
    }
    await assertNoDuplicatePhone(db, input.branchId, phone, input.guardianId);
    await db.guardian.update({ where: { id: input.guardianId }, data });
    return { id: input.guardianId };
  }

  await assertNoDuplicatePhone(db, input.branchId, phone);
  return db.guardian.create({ data: { ...data, branchId: input.branchId }, select: { id: true } });
}

/** Parents of the branch matching a name / phone / email fragment (pickers). */
export async function searchGuardians(db: Db, branchId: string, q: string) {
  const digits = q.replace(/\D/g, "").replace(/^0/, "");
  return db.guardian.findMany({
    where: {
      branchId,
      OR: [
        { fullName: { contains: q, mode: "insensitive" } },
        { email: { contains: q, mode: "insensitive" } },
        ...(digits.length >= 4 ? [{ phone: { contains: digits } }] : []),
      ],
    },
    orderBy: { fullName: "asc" },
    take: 10,
    select: {
      id: true,
      fullName: true,
      phone: true,
      email: true,
      students: { select: { student: { select: { fullName: true } } } },
    },
  });
}

// ── Students ────────────────────────────────────────────────────────────────────

function studentData(input: Omit<UpdateStudentInput, "studentId" | "status">) {
  return {
    fullName: input.fullName,
    nickname: input.nickname || null,
    dateOfBirth: day(input.dateOfBirth || undefined),
    schoolName: input.schoolName || null,
    gradeLevel: input.gradeLevel || null,
    medicalNotes: input.medicalNotes || null,
    notes: input.notes || null,
    photoConsent: input.photoConsent,
  };
}

export async function createStudent(db: Db, input: CreateStudentInput) {
  let guardianId: string;
  if (input.guardianMode === "existing") {
    const g = await db.guardian.findUnique({ where: { id: input.existingGuardianId! }, select: { id: true, branchId: true } });
    if (!g || g.branchId !== input.branchId) throw Errors.validation("Choose a parent from this branch", { existingGuardianId: ["Not in this branch"] });
    guardianId = g.id;
  } else {
    const phone = toE164(input.guardianPhone!);
    await assertNoDuplicatePhone(db, input.branchId, phone).catch(() => {
      throw Errors.validation("This number is already registered for a parent in this branch", {
        guardianPhone: ["Choose \"Existing parent\" and pick them instead"],
      });
    });
    const g = await db.guardian.create({
      data: { branchId: input.branchId, fullName: input.guardianName!, phone, email: input.guardianEmail ? input.guardianEmail.toLowerCase() : null },
      select: { id: true },
    });
    guardianId = g.id;
  }

  const studentCode = await nextStudentCode(db, input.branchId);
  return db.student.create({
    data: {
      branchId: input.branchId,
      studentCode,
      ...studentData(input),
      guardians: { create: { guardianId, relationship: input.relationship, isPrimary: true, isBillingContact: true } },
    },
    select: { id: true, studentCode: true },
  });
}

export async function updateStudent(db: Db, input: UpdateStudentInput) {
  const s = await db.student.findFirst({ where: { id: input.studentId, deletedAt: null }, select: { id: true } });
  if (!s) throw Errors.notFound("Student");
  if (input.status !== "ACTIVE") {
    const active = await db.enrollment.count({ where: { studentId: input.studentId, status: "ACTIVE" } });
    if (active > 0) {
      throw Errors.conflict(`The student is still actively enrolled in ${active} class(es). Withdraw or complete the enrolment first.`);
    }
  }
  await db.student.update({ where: { id: input.studentId }, data: { ...studentData(input), status: input.status } });
  return { id: input.studentId };
}

// ── Links ───────────────────────────────────────────────────────────────────────

/** One primary parent and one billing contact per student: setting one clears the others. */
async function normaliseFlags(db: Db, studentId: string, guardianId: string, flags: { isPrimary: boolean; isBillingContact: boolean }) {
  if (flags.isPrimary) {
    await db.studentGuardian.updateMany({ where: { studentId, guardianId: { not: guardianId } }, data: { isPrimary: false } });
  }
  if (flags.isBillingContact) {
    await db.studentGuardian.updateMany({ where: { studentId, guardianId: { not: guardianId } }, data: { isBillingContact: false } });
  }
}

export async function linkGuardian(db: Db, input: GuardianLinkInput) {
  const [student, guardian] = await Promise.all([
    db.student.findFirst({ where: { id: input.studentId, deletedAt: null }, select: { branchId: true } }),
    db.guardian.findUnique({ where: { id: input.guardianId }, select: { branchId: true } }),
  ]);
  if (!student) throw Errors.notFound("Student");
  if (!guardian || guardian.branchId !== student.branchId) throw Errors.validation("The parent must belong to the student's branch");

  await normaliseFlags(db, input.studentId, input.guardianId, input);
  await db.studentGuardian.upsert({
    where: { studentId_guardianId: { studentId: input.studentId, guardianId: input.guardianId } },
    update: { relationship: input.relationship, isPrimary: input.isPrimary, isBillingContact: input.isBillingContact },
    create: {
      studentId: input.studentId,
      guardianId: input.guardianId,
      relationship: input.relationship,
      isPrimary: input.isPrimary,
      isBillingContact: input.isBillingContact,
    },
  });
  await ensurePrimary(db, input.studentId);
}

export async function unlinkGuardian(db: Db, input: { studentId: string; guardianId: string }) {
  const links = await db.studentGuardian.findMany({ where: { studentId: input.studentId }, select: { guardianId: true } });
  if (!links.some((l) => l.guardianId === input.guardianId)) throw Errors.notFound("Link");
  if (links.length <= 1) throw Errors.conflict("A student needs at least one parent. Link another parent first.");
  await db.studentGuardian.delete({ where: { studentId_guardianId: { studentId: input.studentId, guardianId: input.guardianId } } });
  await ensurePrimary(db, input.studentId);
}

/** Keeps exactly one primary contact and one billing contact (notifications and invoices need them). */
async function ensurePrimary(db: Db, studentId: string) {
  const links = await db.studentGuardian.findMany({
    where: { studentId },
    orderBy: { guardian: { createdAt: "asc" } },
    select: { guardianId: true, isPrimary: true, isBillingContact: true },
  });
  const first = links[0];
  if (!first) return;
  if (!links.some((l) => l.isPrimary)) {
    await db.studentGuardian.update({ where: { studentId_guardianId: { studentId, guardianId: first.guardianId } }, data: { isPrimary: true } });
  }
  if (!links.some((l) => l.isBillingContact)) {
    const billing = links.find((l) => l.isPrimary) ?? first;
    await db.studentGuardian.update({ where: { studentId_guardianId: { studentId, guardianId: billing.guardianId } }, data: { isBillingContact: true } });
  }
}
