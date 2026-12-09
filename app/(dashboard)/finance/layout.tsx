import { requirePagePermission } from "@/lib/auth/guards";
import { FinanceTabs } from "@/components/finance/finance-tabs";

/** Finance is restricted to SUPER_ADMIN and FINANCE (404 for everyone else; RLS enforces the same). */
export default async function FinanceLayout({ children }: { children: React.ReactNode }) {
  await requirePagePermission("finance:read");
  return (
    <>
      <FinanceTabs />
      {children}
    </>
  );
}
