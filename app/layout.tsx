import type { Metadata, Viewport } from "next";
import { Plus_Jakarta_Sans } from "next/font/google";
import { AuthHashRedirect } from "@/components/auth/auth-hash-redirect";
import { Toaster } from "@/components/ui/sonner";
import "./globals.css";

const jakarta = Plus_Jakarta_Sans({ subsets: ["latin"], variable: "--font-jakarta", display: "swap" });

export const metadata: Metadata = {
  title: { default: "RACER Robotic & Coding Academy", template: "%s · RACER Academy" },
  description: "Kursus robotik dan coding untuk anak: Scratch · MRT · Huna · Sensor Set MRT. Daftar Free Trial sekarang.",
};

export const viewport: Viewport = { themeColor: "#e2552b" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="id" className={jakarta.variable}>
      <body className="min-h-dvh font-sans">
        {children}
        <AuthHashRedirect />
        <Toaster />
      </body>
    </html>
  );
}
