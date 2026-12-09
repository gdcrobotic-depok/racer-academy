"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils/cn";

interface Tab {
  href: string;
  label: string;
  exact?: boolean;
}
interface Group {
  label: string;
  href: string;
  tabs: Tab[];
}

/** Finance is grouped by job: overview, receivables, payables, cash, ledger, reports. */
const GROUPS: Group[] = [
  { label: "Overview", href: "/finance", tabs: [{ href: "/finance", label: "Overview", exact: true }] },
  {
    label: "Receivables",
    href: "/finance/ar",
    tabs: [
      { href: "/finance/ar", label: "Aging", exact: true },
      { href: "/finance/ar/adjustments", label: "Credit notes & write-offs" },
      { href: "/finance/ar/credits", label: "Customer credit" },
      { href: "/finance/ar/customers", label: "Customer cards" },
    ],
  },
  {
    label: "Payables",
    href: "/finance/ap",
    tabs: [
      { href: "/finance/ap", label: "Aging", exact: true },
      { href: "/finance/ap/bills", label: "Bills" },
      { href: "/finance/ap/payments", label: "Payments" },
      { href: "/finance/ap/vendors", label: "Vendors" },
      { href: "/finance/expenses", label: "Quick expenses" },
    ],
  },
  {
    label: "Cash & bank",
    href: "/finance/cash",
    tabs: [
      { href: "/finance/cash", label: "Cash position", exact: true },
      { href: "/finance/cash/transfers", label: "Transfers" },
      { href: "/finance/cash/reconciliation", label: "Bank reconciliation" },
    ],
  },
  {
    label: "General ledger",
    href: "/finance/ledger",
    tabs: [
      { href: "/finance/ledger", label: "Ledger" },
      { href: "/finance/journals", label: "Journals" },
      { href: "/finance/accounts", label: "Chart of accounts" },
      { href: "/finance/periods", label: "Periods" },
    ],
  },
  {
    label: "Reports",
    href: "/finance/reports/profit-loss",
    tabs: [
      { href: "/finance/reports/profit-loss", label: "Profit & loss" },
      { href: "/finance/reports/balance-sheet", label: "Balance sheet" },
      { href: "/finance/reports/cash-flow", label: "Cash flow" },
      { href: "/finance/reports/trial-balance", label: "Trial balance" },
    ],
  },
];

const matches = (pathname: string, t: Tab) => (t.exact ? pathname === t.href : pathname === t.href || pathname.startsWith(`${t.href}/`));

export function FinanceTabs() {
  const pathname = usePathname();
  const group = GROUPS.find((g) => g.tabs.some((t) => matches(pathname, t))) ?? GROUPS[0]!;

  return (
    <div className="mb-6 grid gap-2">
      <nav aria-label="Finance" className="-mx-4 flex gap-1 overflow-x-auto border-b px-4 sm:mx-0 sm:px-0">
        {GROUPS.map((g) => {
          const active = g === group;
          return (
            <Link
              key={g.href}
              href={g.href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "shrink-0 border-b-2 px-3 py-2 text-sm font-medium",
                active ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              {g.label}
            </Link>
          );
        })}
      </nav>
      {group.tabs.length > 1 ? (
        <nav aria-label={group.label} className="-mx-4 flex gap-1 overflow-x-auto px-4 sm:mx-0 sm:px-0">
          {group.tabs.map((t) => {
            const active = matches(pathname, t);
            return (
              <Link
                key={t.href}
                href={t.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "shrink-0 rounded-full px-3 py-1 text-sm",
                  active ? "bg-accent font-medium text-accent-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                {t.label}
              </Link>
            );
          })}
        </nav>
      ) : null}
    </div>
  );
}
