import { requirePagePermission } from "@/lib/auth/guards";
import { hasPermission } from "@/lib/auth/permissions";
import { SettingsTabs, type SettingsTab } from "@/components/settings/settings-tabs";

const TABS: (SettingsTab & { permission: "inbox:access" | "settings:manage" })[] = [
  { href: "/inbox", label: "Chats", permission: "inbox:access", exact: true },
  { href: "/inbox/agent", label: "WhatsApp AI", permission: "settings:manage" },
  { href: "/inbox/knowledge", label: "Knowledge base", permission: "settings:manage" },
  { href: "/inbox/templates", label: "Message templates", permission: "settings:manage" },
];

/** WA Agent: chats for branch managers; AI settings and message templates for super admins. */
export default async function WaAgentLayout({ children }: { children: React.ReactNode }) {
  const user = await requirePagePermission("inbox:access");
  const tabs = TABS.filter((t) => hasPermission(user.roles, t.permission));
  return (
    <>
      {tabs.length > 1 ? (
        <SettingsTabs label="WA Agent" tabs={tabs.map(({ href, label, exact }) => ({ href, label, exact }))} />
      ) : null}
      {children}
    </>
  );
}
