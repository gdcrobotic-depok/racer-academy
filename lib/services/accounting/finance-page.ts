import "server-only";
import { financeBranchIds } from "@/lib/auth/finance-scope";
import { branchScope } from "@/lib/auth/permissions";
import type { AuthUser } from "@/lib/auth/session";
import type { Db } from "@/lib/db/prisma";
import { dateKeyInZone, DEFAULT_TIMEZONE } from "@/lib/utils/dates";
import { reportRangeSchema } from "@/lib/validations/finance";

/** Shared report-page setup: default range (month to date), branch scope, branch list. */
export function reportContext(user: AuthUser, raw: Record<string, string | string[] | undefined>, defaults?: { from: string; to: string }) {
  const today = dateKeyInZone(new Date(), DEFAULT_TIMEZONE);
  const range = reportRangeSchema(defaults ?? { from: `${today.slice(0, 7)}-01`, to: today }).parse(raw);
  const from = range.from <= range.to ? range.from : range.to;
  return { today, from, to: range.to, branch: range.branch, branchIds: financeBranchIds(user, range.branch) };
}

export async function financeBranches(db: Db, user: AuthUser) {
  const scope = branchScope(user.roles, "finance:read");
  return db.branch.findMany({
    where: { isActive: true, ...(scope.all ? {} : { id: { in: scope.branchIds } }) },
    orderBy: { name: "asc" },
    select: { id: true, name: true },
  });
}
