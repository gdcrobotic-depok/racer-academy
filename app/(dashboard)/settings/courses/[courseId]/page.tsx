import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { z } from "zod";
import { requirePagePermission } from "@/lib/auth/guards";
import { withRLS } from "@/lib/db/with-rls";
import { COURSE_TRACK_LABEL } from "@/lib/constants/settings";
import { getCourseCurriculum } from "@/lib/services/settings/course-admin.service";
import { CurriculumEditor } from "@/components/settings/curriculum-editor";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";

export const metadata = { title: "Curriculum" };

export default async function CurriculumPage({ params }: { params: Promise<{ courseId: string }> }) {
  const user = await requirePagePermission("settings:manage");
  const courseId = z.uuid().safeParse((await params).courseId).data;
  if (!courseId) notFound();

  const course = await withRLS(user, (tx) => getCourseCurriculum(tx, courseId));
  if (!course) notFound();
  const lessons = course.modules.reduce((s, m) => s + m.lessons.length, 0);
  const minutes = course.modules.reduce((s, m) => s + m.lessons.reduce((t, l) => t + l.durationMinutes, 0), 0);

  return (
    <>
      <PageHeader
        title={`${course.code} · ${course.name}${course.isActive ? "" : " (inactive)"}`}
        description={`${COURSE_TRACK_LABEL[course.track]} · level ${course.level} · ${course.modules.length} module(s), ${lessons} lesson(s)${
          minutes ? ` · ${Math.round(minutes / 6) / 10} hours` : ""
        }. Lessons are taught in this order; class sessions and student progress follow it.`}
        actions={
          <Button asChild variant="outline" size="sm">
            <Link href="/settings/courses">
              <ArrowLeft /> All courses
            </Link>
          </Button>
        }
      />
      <CurriculumEditor
        courseId={course.id}
        defaultDuration={course.sessionDurationMinutes}
        modules={course.modules.map((m) => ({
          id: m.id,
          title: m.title,
          description: m.description ?? "",
          lessons: m.lessons.map((l) => ({
            id: l.id,
            title: l.title,
            objectives: l.objectives ?? "",
            contentUrl: l.contentUrl ?? "",
            durationMinutes: l.durationMinutes,
            usage: l._count.progress + l._count.sessions,
          })),
        }))}
      />
    </>
  );
}
