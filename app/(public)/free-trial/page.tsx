import type { Metadata } from "next";
import { prisma } from "@/lib/db/prisma";
import { getPublicBranches, getTrialCourses } from "@/lib/services/catalog.service";
import { TrialBookingFlow } from "@/components/crm/trial-booking-flow";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Daftar Free Trial" };

export default async function FreeTrialPage() {
  const [branches, courses] = await Promise.all([getPublicBranches(prisma), getTrialCourses(prisma)]);

  return (
    <div className="mx-auto max-w-2xl px-4 py-10 sm:py-16">
      <TrialBookingFlow
        branches={branches}
        courses={courses.map((c) => ({ id: c.id, name: c.name, minAge: c.minAge, maxAge: c.maxAge }))}
      />
    </div>
  );
}
