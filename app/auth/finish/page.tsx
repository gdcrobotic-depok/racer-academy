import type { Metadata } from "next";
import { AuthFinish } from "@/components/auth/auth-finish";

export const metadata: Metadata = { title: "Signing in", robots: { index: false } };

export default function AuthFinishPage() {
  return (
    <div className="grid min-h-dvh place-items-center bg-muted/40 px-4">
      <AuthFinish />
    </div>
  );
}
