import "server-only";
import { notFound, redirect } from "next/navigation";
import { Errors } from "@/lib/utils/errors";
import { branchScope, hasPermission, type Permission } from "./permissions";
import { getCurrentUser, type AuthUser } from "./session";

// ── Server actions / route handlers: throw AppError (rendered as ActionResult) ──

export async function requireUser(): Promise<AuthUser> {
  const user = await getCurrentUser();
  if (!user) throw Errors.unauthorized();
  return user;
}

/** Without `branchId`: permission anywhere. With it: permission for that branch. */
export async function requirePermission(permission: Permission, branchId?: string): Promise<AuthUser> {
  const user = await requireUser();
  assertPermission(user, permission, branchId);
  return user;
}

export function assertPermission(user: AuthUser, permission: Permission, branchId?: string): void {
  if (!hasPermission(user.roles, permission, branchId)) throw Errors.forbidden();
}

// ── Pages / layouts: redirect or 404 ────────────────────────────────────────────

export async function requirePageUser(): Promise<AuthUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}

/** 404 instead of 403 so restricted areas (e.g. /finance) are not discoverable. */
export async function requirePagePermission(permission: Permission): Promise<AuthUser> {
  const user = await requirePageUser();
  if (!hasPermission(user.roles, permission)) notFound();
  return user;
}

// ── Query helpers ──────────────────────────────────────────────────────────────

/** Prisma `where` fragment limiting rows to branches the permission reaches. */
export function branchWhere(user: AuthUser, permission: Permission): { branchId?: { in: string[] } } {
  const scope = branchScope(user.roles, permission);
  return scope.all ? {} : { branchId: { in: scope.branchIds } };
}
