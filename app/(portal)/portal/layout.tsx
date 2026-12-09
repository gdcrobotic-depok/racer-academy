import Link from "next/link";
import { LogOut } from "lucide-react";
import { requirePagePermission } from "@/lib/auth/guards";
import { signOutAction } from "@/lib/actions/auth.actions";
import { BrandLogo } from "@/components/layout/brand-logo";
import { Button } from "@/components/ui/button";

export const metadata = { title: { default: "Portal", template: "%s · RACER Portal" } };

export default async function PortalLayout({ children }: { children: React.ReactNode }) {
  await requirePagePermission("portal:access");

  return (
    <div className="min-h-dvh bg-muted/30">
      <header className="sticky top-0 z-20 border-b bg-background/90 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-3xl items-center justify-between px-4">
          <Link href="/portal" className="flex items-center gap-2 font-bold">
            <BrandLogo className="size-9" priority />
            RACER <span className="font-medium text-muted-foreground">Portal</span>
          </Link>
          <form action={signOutAction}>
            <Button type="submit" variant="ghost" size="sm">
              <LogOut /> Keluar
            </Button>
          </form>
        </div>
      </header>
      <main className="mx-auto w-full max-w-3xl p-4 sm:p-6">{children}</main>
    </div>
  );
}
