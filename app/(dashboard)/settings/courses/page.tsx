import { requirePagePermission } from "@/lib/auth/guards";
import { withRLS } from "@/lib/db/with-rls";
import { listCoursesAdmin, listKitTypes } from "@/lib/services/settings/course-admin.service";
import { CourseEditor } from "@/components/settings/course-editor";
import { PageHeader } from "@/components/layout/page-header";

export const metadata = { title: "Courses" };

export default async function CoursesPage() {
  const user = await requirePagePermission("settings:manage");
  const [courses, kitTypes] = await withRLS(user, async (tx) => [await listCoursesAdmin(tx), await listKitTypes(tx)] as const);

  return (
    <>
      <PageHeader
        title="Courses"
        description="The course catalogue: what the website offers, which courses can be booked as a free trial, and what batches are built from. Open a course's curriculum to edit its modules and lessons."
      />
      <CourseEditor
        kitTypes={kitTypes.map((k) => ({ id: k.id, label: `${k.code} · ${k.name}` }))}
        courses={courses.map((c) => ({
          id: c.id,
          code: c.code,
          slug: c.slug,
          name: c.name,
          description: c.description ?? "",
          track: c.track,
          level: c.level,
          minAge: c.minAge,
          maxAge: c.maxAge,
          sessionDurationMinutes: c.sessionDurationMinutes,
          totalSessions: c.totalSessions,
          requiredKitTypeId: c.requiredKitTypeId ?? "",
          kitName: c.requiredKitType?.name ?? null,
          isTrialAvailable: c.isTrialAvailable,
          isActive: c.isActive,
          modules: c._count.modules,
          batches: c._count.batches,
          plans: c._count.billingPlans,
        }))}
      />
    </>
  );
}
