import type { Metadata } from "next";
import { requirePageUser } from "@/lib/auth/guards";
import { SetPasswordForm } from "@/components/auth/set-password-form";

export const metadata: Metadata = { title: "Set password", robots: { index: false } };

export default async function SetPasswordPage({ searchParams }: { searchParams: Promise<{ required?: string }> }) {
  const user = await requirePageUser();
  const { required } = await searchParams;
  return (
    <div className="grid min-h-dvh place-items-center bg-muted/40 px-4">
      <SetPasswordForm name={user.fullName} required={required === "1"} />
    </div>
  );
}
