/** Client-safe constants for the Settings area. */
import type { AppRole } from "@/lib/auth/permissions";

/** Roles granted from Settings. PARENT / STUDENT come from the portal-invite flow. */
export const STAFF_ROLES = ["SUPER_ADMIN", "FINANCE", "BRANCH_MANAGER", "TEACHER"] as const satisfies readonly AppRole[];
export type StaffRoleValue = (typeof STAFF_ROLES)[number];

export const ROLE_LABEL: Record<AppRole, string> = {
  SUPER_ADMIN: "Super admin",
  FINANCE: "Finance",
  BRANCH_MANAGER: "Branch manager",
  TEACHER: "Teacher",
  PARENT: "Parent",
  STUDENT: "Student",
};

/** Branch rules per role — mirrored by the user_roles_scope_chk constraint. */
export const ROLE_BRANCH_RULE: Record<StaffRoleValue, "none" | "required" | "optional"> = {
  SUPER_ADMIN: "none",
  FINANCE: "optional",
  BRANCH_MANAGER: "required",
  TEACHER: "required",
};

export const TIMEZONES = [
  { value: "Asia/Jakarta", label: "WIB — Asia/Jakarta" },
  { value: "Asia/Pontianak", label: "WIB — Asia/Pontianak" },
  { value: "Asia/Makassar", label: "WITA — Asia/Makassar" },
  { value: "Asia/Jayapura", label: "WIT — Asia/Jayapura" },
] as const;

export const COURSE_TRACKS = ["BLOCK_CODING", "TEXT_CODING", "ELECTRONICS", "ROBOTICS"] as const;
export const COURSE_TRACK_LABEL: Record<(typeof COURSE_TRACKS)[number], string> = {
  BLOCK_CODING: "Block coding",
  TEXT_CODING: "Text coding",
  ELECTRONICS: "Electronics",
  ROBOTICS: "Robotics",
};

/** WhatsApp Cloud API limit for a template body. */
export const WHATSAPP_BODY_MAX = 1024;
