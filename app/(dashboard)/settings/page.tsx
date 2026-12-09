import { redirect } from "next/navigation";
import { requirePageUser } from "@/lib/auth/guards";
import { hasPermission } from "@/lib/auth/permissions";

export default async function SettingsIndex() {
  const user = await requirePageUser();
  redirect(hasPermission(user.roles, "settings:manage") ? "/settings/branches" : "/settings/rooms");
}
