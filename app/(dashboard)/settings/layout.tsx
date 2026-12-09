import { notFound } from "next/navigation";
import { requirePageUser } from "@/lib/auth/guards";
import { hasPermission } from "@/lib/auth/permissions";
import { SettingsTabs, type SettingsTab } from "@/components/settings/settings-tabs";

const TABS: (SettingsTab & { permission: "settings:manage" | "classes:manage" })[] = [
  { href: "/settings/branches", label: "Branches", permission: "settings:manage" },
  { href: "/settings/courses", label: "Courses", permission: "settings:manage" },
  { href: "/settings/rooms", label: "Rooms", permission: "classes:manage" },
  { href: "/settings/users", label: "Users & roles", permission: "settings:manage" },
  { href: "/settings/teachers", label: "Teachers", permission: "settings:manage" },
  { href: "/settings/availability", label: "Availability", permission: "classes:manage" },
];

/** Super admins see everything; branch managers see rooms and teacher availability for their branches. */
export default async function SettingsLayout({ children }: { children: React.ReactNode }) {
  const user = await requirePageUser();
  const tabs = TABS.filter((t) => hasPermission(user.roles, t.permission));
  if (tabs.length === 0) notFound();
  return (
    <>
      <SettingsTabs tabs={tabs.map(({ href, label }) => ({ href, label }))} />
      {children}
    </>
  );
}
