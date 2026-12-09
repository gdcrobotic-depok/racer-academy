import "server-only";
import { branchScope, hasPermission, type Permission } from "@/lib/auth/permissions";
import type { AuthUser } from "@/lib/auth/session";
import { prisma, type Db } from "@/lib/db/prisma";
import { dateKeyInZone, DEFAULT_TIMEZONE } from "@/lib/utils/dates";
import { reportRangeSchema } from "@/lib/validations/finance";

/** Branch filter for a permission: undefined = every branch. */
export function scopeIds(user: AuthUser, permission: Permission = "schools:read"): string[] | undefined {
  const scope = branchScope(user.roles, permission);
  return scope.all ? undefined : scope.branchIds;
}

export function schoolCaps(user: AuthUser) {
  return {
    manage: hasPermission(user.roles, "schools:write"),
    bill: hasPermission(user.roles, "billing:write"),
    receive: hasPermission(user.roles, "finance:write"),
  };
}

export const todayKey = () => dateKeyInZone(new Date(), DEFAULT_TIMEZONE);

/** ?branch=&from=&to= for school pages, limited to what the user may read. */
export function schoolRange(user: AuthUser, raw: Record<string, string | string[] | undefined>, defaults?: { from: string; to: string }) {
  const today = todayKey();
  const range = reportRangeSchema(defaults ?? { from: `${today.slice(0, 4)}-01-01`, to: today }).parse(raw);
  const scope = scopeIds(user);
  const branch = range.branch && (!scope || scope.includes(range.branch)) ? range.branch : undefined;
  return {
    today,
    from: range.from <= range.to ? range.from : range.to,
    to: range.to,
    branch,
    branchIds: branch ? [branch] : scope,
  };
}

export async function readableBranches(db: Db, user: AuthUser) {
  const ids = scopeIds(user);
  return db.branch.findMany({ where: { isActive: true, ...(ids ? { id: { in: ids } } : {}) }, orderBy: { name: "asc" }, select: { id: true, name: true } });
}

export async function writableBranches(db: Db, user: AuthUser, permission: Permission = "schools:write") {
  const ids = scopeIds(user, permission);
  const rows = await db.branch.findMany({ where: { isActive: true, ...(ids ? { id: { in: ids } } : {}) }, orderBy: { name: "asc" }, select: { id: true, name: true } });
  return rows.map((b) => ({ id: b.id, label: b.name }));
}

export async function courseOptions(db: Db) {
  const rows = await db.course.findMany({ where: { isActive: true }, orderBy: [{ track: "asc" }, { level: "asc" }], select: { id: true, code: true, name: true } });
  return rows.map((c) => ({ id: c.id, label: `${c.name} (${c.code})` }));
}

/** Active teachers assigned to the given branches. */
export async function teacherOptions(db: Db, branchIds?: string[]) {
  const rows = await db.teacherProfile.findMany({
    where: { isActive: true, user: { roles: { some: { role: "TEACHER", ...(branchIds ? { branchId: { in: branchIds } } : {}) } } } },
    orderBy: { user: { fullName: "asc" } },
    select: { id: true, user: { select: { fullName: true } } },
  });
  return rows.map((t) => ({ id: t.id, label: t.user.fullName }));
}

/** People who can own school accounts (managers and admins) — names only, read on the service connection. */
export async function staffOptions(branchIds?: string[]) {
  const rows = await prisma.profile.findMany({
    where: {
      isActive: true,
      roles: { some: { OR: [{ role: "SUPER_ADMIN" }, { role: "BRANCH_MANAGER", ...(branchIds ? { branchId: { in: branchIds } } : {}) }] } },
    },
    orderBy: { fullName: "asc" },
    select: { id: true, fullName: true },
  });
  return rows.map((p) => ({ id: p.id, label: p.fullName }));
}

export async function schoolOptions(db: Db, branchIds?: string[]) {
  const rows = await db.school.findMany({ where: { isActive: true, ...(branchIds ? { branchId: { in: branchIds } } : {}) }, orderBy: { name: "asc" }, select: { id: true, name: true, code: true } });
  return rows.map((s) => ({ id: s.id, label: s.name }));
}

export async function openDealOptions(db: Db, branchIds?: string[]) {
  const rows = await db.schoolDeal.findMany({
    where: { stage: { notIn: ["WON", "LOST"] }, ...(branchIds ? { school: { branchId: { in: branchIds } } } : {}) },
    orderBy: { createdAt: "desc" },
    select: { id: true, title: true, schoolId: true },
  });
  return rows.map((d) => ({ id: d.id, label: d.title, schoolId: d.schoolId }));
}
