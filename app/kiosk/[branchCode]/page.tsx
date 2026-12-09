import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db/prisma";
import { KioskApp } from "@/components/attendance/kiosk-app";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Attendance kiosk", robots: { index: false, follow: false } };

/** Public route for the lab tablet; everything behind it requires a teacher's code + PIN. */
export default async function KioskPage({ params }: { params: Promise<{ branchCode: string }> }) {
  const { branchCode } = await params;
  if (!/^[A-Za-z0-9-]{2,10}$/.test(branchCode)) notFound();

  const branch = await prisma.branch.findFirst({
    where: { code: branchCode.toUpperCase(), isActive: true },
    select: { code: true, name: true },
  });
  if (!branch) notFound();

  return (
    <div className="min-h-dvh bg-muted/40">
      <KioskApp branchCode={branch.code} branchName={branch.name} />
    </div>
  );
}
