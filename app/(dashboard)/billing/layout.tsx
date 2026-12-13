import Link from "next/link";
import { requirePagePermission } from "@/lib/auth/guards";

const TABS = [
  { href: "/billing/registrations", label: "Registrations" },
  { href: "/billing/invoices", label: "Invoices" },
  { href: "/billing/subscriptions", label: "Subscriptions" },
  { href: "/billing/payments", label: "Payments" },
  { href: "/billing/plans", label: "Plans" },
];

export default async function BillingLayout({ children }: { children: React.ReactNode }) {
  await requirePagePermission("billing:read");
  return (
    <>
      <nav aria-label="Billing" className="-mx-4 mb-6 flex gap-1 overflow-x-auto border-b px-4 sm:mx-0 sm:px-0">
        {TABS.map((t) => (
          <Link
            key={t.href}
            href={t.href}
            className="shrink-0 border-b-2 border-transparent px-3 py-2 text-sm font-medium text-muted-foreground hover:text-foreground"
          >
            {t.label}
          </Link>
        ))}
      </nav>
      {children}
    </>
  );
}
