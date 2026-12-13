import type { Permission } from "@/lib/auth/permissions";

export interface NavItem {
  href: string;
  label: string;
  icon:
    | "dashboard"
    | "leads"
    | "pipeline"
    | "slots"
    | "students"
    | "parents"
    | "classes"
    | "attendance"
    | "kits"
    | "billing"
    | "schools"
    | "finance"
    | "settings"
    | "teach"
    | "inbox"
    | "registrations";
  permission: Permission;
}

/** Only routes that exist are listed; later modules append here. */
export const NAV_ITEMS: NavItem[] = [
  { href: "/dashboard", label: "Dashboard", icon: "dashboard", permission: "dashboard:view" },
  { href: "/crm/pipeline", label: "Pipeline", icon: "pipeline", permission: "crm:read" },
  { href: "/crm/leads", label: "Leads", icon: "leads", permission: "crm:read" },
  { href: "/crm/trial-slots", label: "Trial slots", icon: "slots", permission: "trial:schedule" },
  { href: "/students", label: "Students", icon: "students", permission: "students:read" },
  { href: "/parents", label: "Parents", icon: "parents", permission: "students:read" },
  { href: "/inbox", label: "WA Agent", icon: "inbox", permission: "inbox:access" },
  { href: "/classes", label: "Classes", icon: "classes", permission: "classes:manage" },
  { href: "/attendance", label: "Attendance", icon: "attendance", permission: "classes:manage" },
  { href: "/inventory/kits", label: "Kits", icon: "kits", permission: "classes:manage" },
  { href: "/billing/registrations", label: "Registrations", icon: "registrations", permission: "billing:read" },
  { href: "/billing/invoices", label: "Billing", icon: "billing", permission: "billing:read" },
  { href: "/schools", label: "Schools", icon: "schools", permission: "schools:read" },
  { href: "/finance", label: "Finance", icon: "finance", permission: "finance:read" },
  // Branch managers see Rooms + Availability; super admins see every settings tab.
  { href: "/settings", label: "Settings", icon: "settings", permission: "classes:manage" },
  { href: "/teach", label: "Teach", icon: "teach", permission: "teach:access" },
];
