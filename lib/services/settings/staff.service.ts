import "server-only";
import { prisma, type Db } from "@/lib/db/prisma";
import { Errors } from "@/lib/utils/errors";
import type { InviteStaffInput, RoleGrantInput } from "@/lib/validations/settings";
import { createUserWithPassword, inviteOrFindUser, setAuthBan } from "@/lib/services/people/auth-invite";

/** User & role administration (SUPER_ADMIN only; RLS profiles_admin / user_roles_admin). */

const STAFF_ROLE_FILTER = { roles: { some: { role: { in: ["SUPER_ADMIN", "FINANCE", "BRANCH_MANAGER", "TEACHER"] as ("SUPER_ADMIN" | "FINANCE" | "BRANCH_MANAGER" | "TEACHER")[] } } } };

export async function listUsers(db: Db, opts: { q?: string; scope: "staff" | "all" }) {
  return db.profile.findMany({
    where: {
      ...(opts.scope === "staff" ? STAFF_ROLE_FILTER : {}),
      ...(opts.q
        ? {
            OR: [
              { fullName: { contains: opts.q, mode: "insensitive" as const } },
              { email: { contains: opts.q, mode: "insensitive" as const } },
            ],
          }
        : {}),
    },
    orderBy: [{ isActive: "desc" }, { fullName: "asc" }],
    take: 300,
    select: {
      id: true,
      fullName: true,
      email: true,
      isActive: true,
      lastLoginAt: true,
      createdAt: true,
      teacherProfile: { select: { id: true, employeeCode: true } },
      roles: {
        orderBy: { role: "asc" },
        select: { id: true, role: true, branchId: true, branch: { select: { code: true } } },
      },
    },
  });
}

/** Creates the account with an admin-chosen password, then grants the roles. */
export async function createStaffWithPassword(input: InviteStaffInput & { password: string; mustChangePassword: boolean }) {
  const { userId } = await createUserWithPassword(input);
  await prisma.userRole.createMany({
    data: input.grants.map((g) => ({ userId, role: g.role, branchId: g.branchId ?? null })),
    skipDuplicates: true,
  });
  return { userId };
}

/** Invites (or finds) the person, then grants every requested role. Re-granting is a no-op. */
export async function inviteStaff(input: InviteStaffInput) {
  const { userId, existing } = await inviteOrFindUser(input.email, input.fullName);
  await prisma.userRole.createMany({
    data: input.grants.map((g) => ({ userId, role: g.role, branchId: g.branchId ?? null })),
    skipDuplicates: true, // unique (user, role, branch) NULLS NOT DISTINCT
  });
  return { userId, existing };
}

export async function grantRole(db: Db, input: { userId: string } & RoleGrantInput) {
  const user = await db.profile.findUnique({ where: { id: input.userId }, select: { isActive: true } });
  if (!user) throw Errors.notFound("User");
  if (!user.isActive) throw Errors.conflict("Reactivate the user before granting roles.");
  await db.userRole.create({ data: { userId: input.userId, role: input.role, branchId: input.branchId ?? null } });
}

export async function revokeRole(db: Db, input: { roleId: string; actorId: string }) {
  const grant = await db.userRole.findUnique({ where: { id: input.roleId }, select: { userId: true, role: true, branchId: true } });
  if (!grant) throw Errors.notFound("Role");

  if (grant.role === "SUPER_ADMIN") {
    if (grant.userId === input.actorId) throw Errors.conflict("You cannot remove your own super admin role.");
    const admins = await db.userRole.count({ where: { role: "SUPER_ADMIN" } });
    if (admins <= 1) throw Errors.conflict("At least one super admin must remain.");
  }
  if (grant.role === "TEACHER" && grant.branchId) {
    const teacher = await db.teacherProfile.findUnique({ where: { userId: grant.userId }, select: { id: true } });
    if (teacher) {
      const upcoming = await db.classSession.count({
        where: { teacherId: teacher.id, branchId: grant.branchId, status: "SCHEDULED", startsAt: { gte: new Date() } },
      });
      if (upcoming > 0) throw Errors.conflict(`This teacher has ${upcoming} upcoming session(s) at the branch. Reassign them first.`);
    }
  }
  await db.userRole.delete({ where: { id: input.roleId } });
  return grant;
}

/** Deactivation blocks the app (profiles.is_active) and the auth session (ban). */
export async function setUserActive(db: Db, input: { userId: string; active: boolean; actorId: string }) {
  if (input.userId === input.actorId && !input.active) throw Errors.conflict("You cannot deactivate yourself.");
  if (!input.active) {
    const isAdmin = await db.userRole.findFirst({ where: { userId: input.userId, role: "SUPER_ADMIN" }, select: { id: true } });
    if (isAdmin) {
      const activeAdmins = await db.userRole.count({ where: { role: "SUPER_ADMIN", user: { isActive: true } } });
      if (activeAdmins <= 1) throw Errors.conflict("At least one active super admin must remain.");
    }
  }
  await db.profile.update({ where: { id: input.userId }, data: { isActive: input.active } });
}

export { setAuthBan };
