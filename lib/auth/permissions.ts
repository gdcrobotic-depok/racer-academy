/**
 * Role → permission matrix. Client-safe (no server imports) so the UI can hide what a
 * user cannot do — but every server action re-checks with the same functions.
 */

export const ROLES = ["SUPER_ADMIN", "FINANCE", "BRANCH_MANAGER", "TEACHER", "PARENT", "STUDENT"] as const;
export type AppRole = (typeof ROLES)[number];

/** branchId null = the grant covers every branch. */
export interface RoleGrant {
  role: AppRole;
  branchId: string | null;
}

export const PERMISSIONS = [
  "dashboard:view",
  "crm:read",
  "crm:write",
  "trial:schedule", // create / cancel trial slots
  "trial:outcome", // record attended / no-show for any trial in the branch
  "students:read",
  "students:write",
  "classes:manage",
  "billing:read",
  "billing:write",
  "finance:read",
  "finance:write",
  "schools:read", // school extracurricular programmes: CRM, demos, contracts, classes, B2B billing
  "schools:write",
  "inbox:access", // WhatsApp inbox: read and reply to parents / students
  "settings:manage",
  "teach:access",
  "portal:access",
] as const;
export type Permission = (typeof PERMISSIONS)[number];

const ROLE_PERMISSIONS: Record<AppRole, readonly Permission[]> = {
  SUPER_ADMIN: PERMISSIONS,
  BRANCH_MANAGER: [
    "dashboard:view",
    "crm:read",
    "crm:write",
    "trial:schedule",
    "trial:outcome",
    "students:read",
    "students:write",
    "classes:manage",
    "billing:read",
    "billing:write",
    "schools:read",
    "schools:write",
    "inbox:access",
  ],
  FINANCE: ["dashboard:view", "students:read", "billing:read", "billing:write", "finance:read", "finance:write", "schools:read"],
  // Teachers record outcomes only for trials they run — checked separately (ownership).
  TEACHER: ["teach:access"],
  PARENT: ["portal:access"],
  STUDENT: ["portal:access"],
};

export function roleHasPermission(role: AppRole, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].includes(permission);
}

/**
 * True when some grant gives `permission` for `branchId`.
 * Omit `branchId` to ask "anywhere?" (e.g. to decide whether to show a menu item).
 */
export function hasPermission(roles: readonly RoleGrant[], permission: Permission, branchId?: string): boolean {
  return roles.some(
    (g) =>
      roleHasPermission(g.role, permission) &&
      (branchId === undefined || g.branchId === null || g.branchId === branchId),
  );
}

export type BranchScope = { all: true } | { all: false; branchIds: string[] };

/** Which branches a permission reaches — used to build query filters. */
export function branchScope(roles: readonly RoleGrant[], permission: Permission): BranchScope {
  const grants = roles.filter((g) => roleHasPermission(g.role, permission));
  if (grants.some((g) => g.branchId === null)) return { all: true };
  return { all: false, branchIds: [...new Set(grants.map((g) => g.branchId as string))] };
}
