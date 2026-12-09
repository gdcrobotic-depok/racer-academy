"use server";

import { revalidatePath } from "next/cache";
import { assertPermission, requireUser } from "@/lib/auth/guards";
import { hasPermission } from "@/lib/auth/permissions";
import { prisma } from "@/lib/db/prisma";
import { withRLS } from "@/lib/db/with-rls";
import { recordAttendanceRegister } from "@/lib/services/operations/attendance-register.service";
import {
  createStudent,
  linkGuardian,
  saveGuardian,
  searchGuardians,
  unlinkGuardian,
  updateStudent,
} from "@/lib/services/people/people-admin.service";
import { runAction, type ActionResult } from "@/lib/utils/action-result";
import { writeAudit } from "@/lib/utils/audit";
import { Errors } from "@/lib/utils/errors";
import {
  attendanceRegisterSchema,
  createStudentSchema,
  guardianLinkSchema,
  guardianSchema,
  guardianSearchSchema,
  guardianUnlinkSchema,
  updateStudentSchema,
} from "@/lib/validations/people";

/**
 * Student / parent master data and the office attendance register. students:write and
 * classes:manage are branch-scoped (BRANCH_MANAGER for their branch, SUPER_ADMIN everywhere);
 * RLS enforces the same rules underneath.
 */

async function studentBranch(studentId: string) {
  const s = await prisma.student.findUnique({ where: { id: studentId }, select: { branchId: true } });
  if (!s) throw Errors.notFound("Student");
  return s.branchId;
}

function revalidatePeople(studentId?: string, guardianId?: string) {
  revalidatePath("/students");
  revalidatePath("/parents");
  if (studentId) revalidatePath(`/students/${studentId}`);
  if (guardianId) revalidatePath(`/parents/${guardianId}`);
}

// ── Students ────────────────────────────────────────────────────────────────────

export async function createStudentAction(input: unknown): Promise<ActionResult<{ id: string; studentCode: string }>> {
  return runAction(async () => {
    const user = await requireUser();
    const data = createStudentSchema.parse(input);
    assertPermission(user, "students:write", data.branchId);
    const student = await withRLS(user, (tx) => createStudent(tx, data));
    await writeAudit({ actorId: user.id, branchId: data.branchId, action: "student.create", entityType: "Student", entityId: student.id });
    revalidatePeople(student.id);
    return student;
  });
}

export async function updateStudentAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requireUser();
    const data = updateStudentSchema.parse(input);
    const branchId = await studentBranch(data.studentId);
    assertPermission(user, "students:write", branchId);
    await withRLS(user, (tx) => updateStudent(tx, data));
    await writeAudit({ actorId: user.id, branchId, action: "student.update", entityType: "Student", entityId: data.studentId, after: { status: data.status } });
    revalidatePeople(data.studentId);
  });
}

// ── Parents ─────────────────────────────────────────────────────────────────────

export async function saveGuardianAction(input: unknown): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const user = await requireUser();
    const data = guardianSchema.parse(input);
    assertPermission(user, "students:write", data.branchId);
    const result = await withRLS(user, (tx) => saveGuardian(tx, data));
    await writeAudit({ actorId: user.id, branchId: data.branchId, action: data.guardianId ? "guardian.update" : "guardian.create", entityType: "Guardian", entityId: result.id });
    revalidatePeople(undefined, result.id);
    return result;
  });
}

export async function searchGuardiansAction(
  input: unknown,
): Promise<ActionResult<{ id: string; fullName: string; phone: string; email: string | null; children: string[] }[]>> {
  return runAction(async () => {
    const user = await requireUser();
    const data = guardianSearchSchema.parse(input);
    assertPermission(user, "students:read", data.branchId);
    const rows = await withRLS(user, (tx) => searchGuardians(tx, data.branchId, data.q));
    return rows.map((g) => ({ id: g.id, fullName: g.fullName, phone: g.phone, email: g.email, children: g.students.map((s) => s.student.fullName) }));
  });
}

export async function linkGuardianAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requireUser();
    const data = guardianLinkSchema.parse(input);
    assertPermission(user, "students:write", await studentBranch(data.studentId));
    await withRLS(user, (tx) => linkGuardian(tx, data));
    revalidatePeople(data.studentId, data.guardianId);
  });
}

export async function unlinkGuardianAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requireUser();
    const data = guardianUnlinkSchema.parse(input);
    const branchId = await studentBranch(data.studentId);
    assertPermission(user, "students:write", branchId);
    await withRLS(user, (tx) => unlinkGuardian(tx, data));
    await writeAudit({ actorId: user.id, branchId, action: "guardian.unlink", entityType: "Student", entityId: data.studentId, after: { guardianId: data.guardianId } });
    revalidatePeople(data.studentId, data.guardianId);
  });
}

// ── Attendance register ─────────────────────────────────────────────────────────

export async function saveAttendanceRegisterAction(
  input: unknown,
): Promise<ActionResult<{ completed: boolean; attended: number; absent: number; badgesAwarded: number }>> {
  return runAction(async () => {
    const user = await requireUser();
    const data = attendanceRegisterSchema.parse(input);
    const session = await prisma.classSession.findUnique({ where: { id: data.sessionId }, select: { branchId: true, batchId: true } });
    if (!session) throw Errors.notFound("Session");
    if (!hasPermission(user.roles, "classes:manage", session.branchId)) throw Errors.forbidden();

    const result = await withRLS(user, (tx) => recordAttendanceRegister(tx, { ...data, actorId: user.id }));
    await writeAudit({
      actorId: user.id,
      branchId: session.branchId,
      action: "attendance.register",
      entityType: "ClassSession",
      entityId: data.sessionId,
      after: { marked: data.entries.length, completed: result.completed },
    });
    revalidatePath("/attendance");
    revalidatePath(`/classes/${session.batchId}`);
    revalidatePath(`/classes/${session.batchId}/sessions/${data.sessionId}`);
    return result;
  });
}
