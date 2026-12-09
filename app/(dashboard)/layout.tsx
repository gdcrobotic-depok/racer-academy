import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { LogOut } from "lucide-react";
import { requirePageUser } from "@/lib/auth/guards";
import { hasPermission } from "@/lib/auth/permissions";
import { signOutAction } from "@/lib/actions/auth.actions";
import { AppNav } from "@/components/layout/app-nav";
import { BrandLogo } from "@/components/layout/brand-logo";
import { NAV_ITEMS } from "@/components/layout/nav-config";
import { Button } from "@/components/ui/button";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const user = await requirePageUser();
  // Back office only; teachers and families land in their own areas.
  if (!hasPermission(user.roles, "dashboard:view")) {
    if (hasPermission(user.roles, "teach:access")) redirect("/teach");
    if (hasPermission(user.roles, "portal:access")) redirect("/portal");
    notFound();
  }

  const items = NAV_ITEMS.filter((item) => hasPermission(user.roles, item.permission));
  const roleLabel = [...new Set(user.roles.map((r) => r.role.replaceAll("_", " ").toLowerCase()))].join(", ");

  return (
    <div className="min-h-dvh bg-muted/30 lg:grid lg:grid-cols-[15rem_1fr]">
      <aside className="hidden border-r bg-background lg:flex lg:flex-col lg:gap-6 lg:p-4">
        <Link href="/dashboard" className="flex items-center gap-2.5 px-2 font-bold">
          <BrandLogo className="size-10" priority />
          <span className="leading-tight">
            RACER
            <span className="block text-xs font-medium text-muted-foreground">Robotic Indonesia</span>
          </span>
        </Link>
        <AppNav items={items} orientation="vertical" />
        <div className="mt-auto grid gap-2 border-t pt-4 text-sm">
          <div className="px-2">
            <p className="truncate font-medium">{user.fullName}</p>
            <p className="truncate text-xs text-muted-foreground capitalize">{roleLabel}</p>
          </div>
          <form action={signOutAction}>
            <Button type="submit" variant="ghost" size="sm" className="w-full justify-start">
              <LogOut /> Sign out
            </Button>
          </form>
        </div>
      </aside>

      <div className="min-w-0">
        <header className="sticky top-0 z-20 grid gap-2 border-b bg-background/90 px-4 py-3 backdrop-blur lg:hidden">
          <div className="flex items-center justify-between">
            <Link href="/dashboard" className="flex items-center gap-2 font-bold">
              <BrandLogo className="size-8" priority /> RACER
            </Link>
            <form action={signOutAction}>
              <Button type="submit" variant="ghost" size="icon" aria-label="Sign out">
                <LogOut />
              </Button>
            </form>
          </div>
          <AppNav items={items} orientation="horizontal" />
        </header>
        <main className="mx-auto w-full max-w-7xl p-4 sm:p-6">{children}</main>
      </div>
    </div>
  );
}
