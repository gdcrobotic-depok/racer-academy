"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils/cn";

const TABS = [
  { href: "/schools", label: "Overview", exact: true },
  { href: "/schools/pipeline", label: "Pipeline" },
  { href: "/schools/list", label: "Schools" },
  { href: "/schools/demos", label: "Demos" },
  { href: "/schools/contracts", label: "Contracts & classes" },
  { href: "/schools/billing", label: "Billing" },
];

const UUID = /^\/schools\/[0-9a-f-]{36}/;

export function SchoolsTabs() {
  const pathname = usePathname();
  const isActive = (t: (typeof TABS)[number]) =>
    t.exact ? pathname === t.href : pathname === t.href || pathname.startsWith(`${t.href}/`) || (t.href === "/schools/list" && UUID.test(pathname));
  return (
    <nav aria-label="Schools" className="-mx-4 mb-6 flex gap-1 overflow-x-auto border-b px-4 sm:mx-0 sm:px-0">
      {TABS.map((t) => (
        <Link
          key={t.href}
          href={t.href}
          aria-current={isActive(t) ? "page" : undefined}
          className={cn(
            "shrink-0 border-b-2 px-3 py-2 text-sm font-medium",
            isActive(t) ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
          )}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
