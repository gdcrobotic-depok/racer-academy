"use server";

import { revalidatePath } from "next/cache";
import { assertPermission, requirePermission, requireUser } from "@/lib/auth/guards";
import { withRLS } from "@/lib/db/with-rls";
import { replaceAvailability } from "@/lib/services/settings/availability.service";
import {
  deleteLesson,
  deleteModule,
  moveCurriculumItem,
  saveCourse,
  saveLesson,
  saveModule,
} from "@/lib/services/settings/course-admin.service";
import { saveBranch, saveRoom } from "@/lib/services/settings/organisation.service";
import { adminSetPassword, sendPasswordSetupLink } from "@/lib/services/people/auth-invite";
import { createStaffWithPassword, grantRole, inviteStaff, revokeRole, setAuthBan, setUserActive } from "@/lib/services/settings/staff.service";
import { resetTeacherPin, saveTeacher } from "@/lib/services/settings/teacher-admin.service";
import { resetTemplate, saveTemplate } from "@/lib/services/settings/template-admin.service";
import { runAction, type ActionResult } from "@/lib/utils/action-result";
import { writeAudit } from "@/lib/utils/audit";
import { Errors } from "@/lib/utils/errors";
import { enforceRateLimit } from "@/lib/utils/rate-limit";
import {
  availabilitySchema,
  branchSchema,
  courseModuleSchema,
  courseSchema,
  createUserSchema,
  resetPasswordSchema,
  curriculumItemSchema,
  curriculumMoveSchema,
  lessonSchema,
  grantRoleSchema,
  inviteStaffSchema,
  revokeRoleSchema,
  roomSchema,
  teacherIdSchema,
  teacherSchema,
  templateKeySchema,
  templateSchema,
  userActiveSchema,
  userIdSchema,
} from "@/lib/validations/settings";

/**
 * Settings actions. Organisation-wide settings (branches, users, teachers, templates)
 * need settings:manage (SUPER_ADMIN). Rooms and availability belong to a branch and
 * need classes:manage for that branch, so branch managers can maintain their own.
 */

const revalidateSettings = () => revalidatePath("/settings", "layout");

// ── Branches & rooms ────────────────────────────────────────────────────────────

export async function saveBranchAction(input: unknown): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const user = await requirePermission("settings:manage");
    const data = branchSchema.parse(input);
    const result = await withRLS(user, (tx) => saveBranch(tx, data));
    await writeAudit({ actorId: user.id, branchId: result.id, action: data.branchId ? "branch.update" : "branch.create", entityType: "Branch", entityId: result.id });
    revalidateSettings();
    return result;
  });
}

export async function saveRoomAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requireUser();
    const data = roomSchema.parse(input);
    assertPermission(user, "classes:manage", data.branchId);
    await withRLS(user, (tx) => saveRoom(tx, data));
    revalidateSettings();
  });
}

// ── Courses & curriculum (SUPER_ADMIN) ──────────────────────────────────────────

/** Course changes show up on the public site, in trial slots, batches and the LMS. */
function revalidateCourses(courseId?: string) {
  revalidateSettings();
  if (courseId) revalidatePath(`/settings/courses/${courseId}`);
  revalidatePath("/", "layout");
}

export async function saveCourseAction(input: unknown): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const user = await requirePermission("settings:manage");
    const data = courseSchema.parse(input);
    const result = await withRLS(user, (tx) => saveCourse(tx, data));
    await writeAudit({ actorId: user.id, action: data.courseId ? "course.update" : "course.create", entityType: "Course", entityId: result.id });
    revalidateCourses(result.id);
    return result;
  });
}

export async function saveCourseModuleAction(input: unknown): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const user = await requirePermission("settings:manage");
    const data = courseModuleSchema.parse(input);
    const result = await withRLS(user, (tx) => saveModule(tx, data));
    revalidateCourses(result.courseId);
    return { id: result.id };
  });
}

export async function saveLessonAction(input: unknown): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const user = await requirePermission("settings:manage");
    const data = lessonSchema.parse(input);
    const result = await withRLS(user, (tx) => saveLesson(tx, data));
    revalidateCourses(result.courseId);
    return { id: result.id };
  });
}

export async function deleteCurriculumItemAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requirePermission("settings:manage");
    const data = curriculumItemSchema.parse(input);
    const result = await withRLS(user, (tx) => (data.kind === "module" ? deleteModule(tx, data.id) : deleteLesson(tx, data.id)));
    await writeAudit({ actorId: user.id, action: `course.${data.kind}.delete`, entityType: data.kind === "module" ? "CourseModule" : "Lesson", entityId: data.id });
    revalidateCourses(result.courseId);
  });
}

export async function moveCurriculumItemAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requirePermission("settings:manage");
    const data = curriculumMoveSchema.parse(input);
    const result = await withRLS(user, (tx) => moveCurriculumItem(tx, data));
    revalidateCourses(result.courseId);
  });
}

// ── Users & roles (SUPER_ADMIN) ─────────────────────────────────────────────────

/** Creates a staff account with a password set by the admin (no email needed). */
export async function createUserAction(input: unknown): Promise<ActionResult<{ userId: string }>> {
  return runAction(async () => {
    const user = await requirePermission("settings:manage");
    await enforceRateLimit(`staff-create:${user.id}`, 30, 3600);
    const data = createUserSchema.parse(input);
    const result = await createStaffWithPassword(data);
    await writeAudit({
      actorId: user.id,
      action: "user.create",
      entityType: "Profile",
      entityId: result.userId,
      // Never the password.
      after: { email: data.email, mustChangePassword: data.mustChangePassword, grants: data.grants.map((g) => ({ role: g.role, branchId: g.branchId ?? null })) },
    });
    revalidateSettings();
    return result;
  });
}

/** Admin sets a new password for someone else (forgotten password, no email access). */
export async function resetPasswordAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requirePermission("settings:manage");
    const data = resetPasswordSchema.parse(input);
    if (data.userId === user.id) throw Errors.conflict("Change your own password from your account, not here.");
    await enforceRateLimit(`password-reset:${data.userId}`, 10, 3600);
    await adminSetPassword(data);
    await writeAudit({ actorId: user.id, action: "user.password_reset", entityType: "Profile", entityId: data.userId, after: { mustChangePassword: data.mustChangePassword } });
  });
}

export async function inviteStaffAction(input: unknown): Promise<ActionResult<{ existing: boolean }>> {
  return runAction(async () => {
    const user = await requirePermission("settings:manage");
    await enforceRateLimit(`staff-invite:${user.id}`, 30, 3600);
    const data = inviteStaffSchema.parse(input);
    const result = await inviteStaff(data);
    await writeAudit({
      actorId: user.id,
      action: "user.invite",
      entityType: "Profile",
      entityId: result.userId,
      after: { email: data.email, grants: data.grants.map((g) => ({ role: g.role, branchId: g.branchId ?? null })) },
    });
    revalidateSettings();
    return { existing: result.existing };
  });
}

export async function grantRoleAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requirePermission("settings:manage");
    const data = grantRoleSchema.parse(input);
    await withRLS(user, (tx) => grantRole(tx, data));
    await writeAudit({ actorId: user.id, branchId: data.branchId ?? null, action: "role.grant", entityType: "Profile", entityId: data.userId, after: { role: data.role } });
    revalidateSettings();
  });
}

export async function revokeRoleAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requirePermission("settings:manage");
    const { roleId } = revokeRoleSchema.parse(input);
    const grant = await withRLS(user, (tx) => revokeRole(tx, { roleId, actorId: user.id }));
    await writeAudit({ actorId: user.id, branchId: grant.branchId, action: "role.revoke", entityType: "Profile", entityId: grant.userId, before: { role: grant.role } });
    revalidateSettings();
  });
}

export async function setUserActiveAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requirePermission("settings:manage");
    const data = userActiveSchema.parse(input);
    await withRLS(user, (tx) => setUserActive(tx, { ...data, actorId: user.id }));
    await setAuthBan(data.userId, !data.active); // also ends their current sessions' ability to refresh
    await writeAudit({ actorId: user.id, action: data.active ? "user.activate" : "user.deactivate", entityType: "Profile", entityId: data.userId });
    revalidateSettings();
  });
}

/** Re-sends a "set your password" email (expired / already-opened invite). */
export async function sendPasswordLinkAction(input: unknown): Promise<ActionResult<{ email: string }>> {
  return runAction(async () => {
    const user = await requirePermission("settings:manage");
    const { userId } = userIdSchema.parse(input);
    await enforceRateLimit(`password-link:${userId}`, 3, 3600);
    const result = await sendPasswordSetupLink(userId);
    await writeAudit({ actorId: user.id, action: "user.password_link", entityType: "Profile", entityId: userId });
    return result;
  });
}

// ── Teachers (SUPER_ADMIN; service connection for PIN / pay columns) ────────────

export async function saveTeacherAction(input: unknown): Promise<ActionResult<{ teacherId: string }>> {
  return runAction(async () => {
    const user = await requirePermission("settings:manage");
    const data = teacherSchema.parse(input);
    const result = await saveTeacher(data);
    await writeAudit({ actorId: user.id, action: data.teacherId ? "teacher.update" : "teacher.create", entityType: "TeacherProfile", entityId: result.teacherId });
    revalidateSettings();
    revalidatePath("/teach");
    return result;
  });
}

export async function resetTeacherPinAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requirePermission("settings:manage");
    const { teacherId } = teacherIdSchema.parse(input);
    await resetTeacherPin(teacherId);
    await writeAudit({ actorId: user.id, action: "teacher.pin_reset", entityType: "TeacherProfile", entityId: teacherId });
    revalidateSettings();
  });
}

// ── Availability (branch managers for their branch) ─────────────────────────────

export async function saveAvailabilityAction(input: unknown): Promise<ActionResult<{ windows: number }>> {
  return runAction(async () => {
    const user = await requireUser();
    const data = availabilitySchema.parse(input);
    assertPermission(user, "classes:manage", data.branchId);
    const result = await withRLS(user, (tx) => replaceAvailability(tx, data));
    revalidateSettings();
    revalidatePath("/crm/trial-slots");
    return result;
  });
}

// ── Notification templates (SUPER_ADMIN) ────────────────────────────────────────

export async function saveTemplateAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requirePermission("settings:manage");
    const data = templateSchema.parse(input);
    await withRLS(user, (tx) => saveTemplate(tx, data));
    await writeAudit({ actorId: user.id, action: "template.save", entityType: "NotificationTemplate", entityId: `${data.event}:${data.channel}:${data.locale}` });
    revalidatePath("/inbox/templates", "layout");
  });
}

export async function resetTemplateAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requirePermission("settings:manage");
    const key = templateKeySchema.parse(input);
    await withRLS(user, (tx) => resetTemplate(tx, key));
    await writeAudit({ actorId: user.id, action: "template.reset", entityType: "NotificationTemplate", entityId: `${key.event}:${key.channel}:${key.locale}` });
    revalidatePath("/inbox/templates", "layout");
  });
}
