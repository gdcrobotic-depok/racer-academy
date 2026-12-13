"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  CalendarClock,
  Building2,
  ClipboardCheck,
  Contact,
  GraduationCap,
  KanbanSquare,
  Landmark,
  LayoutDashboard,
  MessageCircle,
  Package,
  Presentation,
  Receipt,
  School,
  Settings,
  UserPlus,
  Users,
} from "lucide-react";
import { cn } from "@/lib/utils/cn";
import type { NavItem } from "./nav-config";

const ICONS = {
  dashboard: LayoutDashboard,
  leads: Users,
  pipeline: KanbanSquare,
  slots: CalendarClock,
  students: GraduationCap,
  parents: Contact,
  classes: School,
  attendance: ClipboardCheck,
  kits: Package,
  billing: Receipt,
  schools: Building2,
  finance: Landmark,
  settings: Settings,
  teach: Presentation,
  inbox: MessageCircle,
  registrations: UserPlus,
} as const;

/** Vertical on desktop, horizontal scroller on mobile. Items are pre-filtered by permission on the server. */
export function AppNav({ items, orientation }: { items: NavItem[]; orientation: "vertical" | "horizontal" }) {
  const pathname = usePathname();

  return (
    <nav
      aria-label="Main"
      className={cn(orientation === "vertical" ? "grid gap-1" : "-mx-4 flex gap-1 overflow-x-auto px-4")}
    >
      {items.map((item) => {
        const Icon = ICONS[item.icon];
        const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex shrink-0 items-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition-colors",
              active ? "bg-accent text-accent-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            <Icon className="size-4" />
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
