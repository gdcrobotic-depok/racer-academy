import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { LoginForm } from "@/components/auth/login-form";

export const metadata: Metadata = { title: "Sign in", robots: { index: false } };

const LINK_ERRORS: Record<string, string> = {
  link: "That email link is invalid or has expired. Ask the admin to send you a new password link, or sign in below.",
  auth: "Sign-in via the link failed. Please try again.",
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; error?: string }> }) {
  const { next, error } = await searchParams;
  if (await getCurrentUser()) redirect(next?.startsWith("/") && !next.startsWith("//") ? next : "/dashboard");

  return (
    <div className="grid min-h-dvh place-items-center gap-4 bg-muted/40 px-4">
      <div className="grid w-full max-w-sm gap-3">
        {error && LINK_ERRORS[error] ? (
          <p role="status" className="rounded-md border border-warning/50 bg-warning/10 px-3 py-2 text-sm">
            {LINK_ERRORS[error]}
          </p>
        ) : null}
        <LoginForm next={next} />
      </div>
    </div>
  );
}
