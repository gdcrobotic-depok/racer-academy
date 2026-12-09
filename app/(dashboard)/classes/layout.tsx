import { requirePagePermission } from "@/lib/auth/guards";

export default async function ClassesLayout({ children }: { children: React.ReactNode }) {
  await requirePagePermission("classes:manage");
  return children;
}
