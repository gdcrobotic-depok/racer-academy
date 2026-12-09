import { requirePagePermission } from "@/lib/auth/guards";
import { AttendanceTabs } from "./attendance-tabs";

/** Branch managers and super admins (classes:manage); teachers use /teach. */
export default async function AttendanceLayout({ children }: { children: React.ReactNode }) {
  await requirePagePermission("classes:manage");
  return (
    <>
      <AttendanceTabs />
      {children}
    </>
  );
}
