import "server-only";
import { branchScope } from "./permissions";
import type { AuthUser } from "./session";
import { Errors } from "@/lib/utils/errors";

/**
 * Branch filter for finance queries. Global finance → all branches unless one is picked;
 * branch-scoped finance → their branches (or the picked one if it is theirs).
 * RLS enforces the same rule underneath.
 */
export function financeBranchIds(user: AuthUser, requested?: string): string[] | undefined {
  const scope = branchScope(user.roles, "finance:read");
  if (scope.all) return requested ? [requested] : undefined;
  if (requested) {
    if (!scope.branchIds.includes(requested)) throw Errors.forbidden();
    return [requested];
  }
  return scope.branchIds;
}
