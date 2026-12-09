import Link from "next/link";
import { CalendarDays, Clock, KeyRound, LogOut } from "lucide-react";
import { BrandLogo } from "@/components/layout/brand-logo";
import { requirePagePermission } from "@/lib/auth/guards";
import { hasPermission } from "@/lib/auth/permissions";
import { signOutAction } from "@/lib/actions/auth.actions";
import { Button } from "@/components/ui/button";

export const metadata = { title: { default: "Teach", template: "%s · RACER Teach" } };

export default async function TeachLayout({ children }: { children: React.ReactNode }) {
  const user = await requirePagePermission("teach:access");

  return (
    <div className="min-h-dvh bg-muted/30">
      <header className="sticky top-0 z-20 border-b bg-background/90 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-2 px-4">
          <Link href="/teach" className="flex items-center gap-2 font-bold">
            <BrandLogo className="size-9" priority />
            RACER <span className="font-medium text-muted-foreground">Teach</span>
          </Link>
          <nav className="flex items-center gap-1">
            {hasPermission(user.roles, "dashboard:view") ? (
              <Button asChild variant="ghost" size="sm">
                <Link href="/dashboard">Back office</Link>
              </Button>
            ) : null}
            {user.teacherId ? (
              <>
                <Button asChild variant="ghost" size="sm">
                  <Link href="/teach/schedule">
                    <CalendarDays /> <span className="hidden sm:inline">Schedule</span>
                  </Link>
                </Button>
                <Button asChild variant="ghost" size="sm">
                  <Link href="/teach/availability">
                    <Clock /> <span className="hidden sm:inline">Availability</span>
                  </Link>
                </Button>
              </>
            ) : null}
            {user.teacherId ? (
              <Button asChild variant="ghost" size="sm">
                <Link href="/teach/pin">
                  <KeyRound /> <span className="hidden sm:inline">Kiosk PIN</span>
                </Link>
              </Button>
            ) : null}
            <form action={signOutAction}>
              <Button type="submit" variant="ghost" size="icon" aria-label="Sign out">
                <LogOut />
              </Button>
            </form>
          </nav>
        </div>
      </header>
      <main className="mx-auto w-full max-w-5xl p-4 sm:p-6">{children}</main>
    </div>
  );
}
