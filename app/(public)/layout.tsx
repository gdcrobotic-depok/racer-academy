import Link from "next/link";
import { BrandLogo } from "@/components/layout/brand-logo";
import { Button } from "@/components/ui/button";

export default function PublicLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="sticky top-0 z-30 border-b bg-background/85 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4">
          <Link href="/" className="flex items-center gap-2 font-bold tracking-tight">
            <BrandLogo className="size-11" priority />
            RACER <span className="hidden font-medium text-muted-foreground sm:inline">Robotic & Coding Academy</span>
          </Link>
          <nav className="flex items-center gap-1">
            <Button asChild variant="ghost" size="sm">
              <Link href="/#kelas">Kelas</Link>
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link href="/daftar">Daftar Kelas</Link>
            </Button>
            <Button asChild size="sm">
              <Link href="/free-trial">Free Trial</Link>
            </Button>
          </nav>
        </div>
      </header>
      <main className="flex-1">{children}</main>
      <footer className="border-t py-8 text-sm text-muted-foreground">
        <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="flex items-center gap-2">
            <BrandLogo className="size-7" /> © {new Date().getFullYear()} RACER Robotic & Coding Academy
          </p>
          <Link href="/login" className="hover:text-foreground">
            Staff login
          </Link>
        </div>
      </footer>
    </div>
  );
}
