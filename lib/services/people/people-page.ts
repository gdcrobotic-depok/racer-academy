import "server-only";
import { branchScope, type Permission } from "@/lib/auth/permissions";
import type { AuthUser } from "@/lib/auth/session";
import type { Db } from "@/lib/db/prisma";

/** Active branches where the user holds `permission` (form branch pickers). */
export async function branchesFor(db: Db, user: AuthUser, permission: Permission) {
  const scope = branchScope(user.roles, permission);
  return db.branch.findMany({
    where: { isActive: true, ...(scope.all ? {} : { id: { in: scope.branchIds } }) },
    orderBy: { name: "asc" },
    select: { id: true, name: true, timezone: true },
  });
}
