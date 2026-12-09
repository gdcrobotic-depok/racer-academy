import { notFound } from "next/navigation";
import { z } from "zod";
import { requirePagePermission } from "@/lib/auth/guards";
import { hasPermission } from "@/lib/auth/permissions";
import { withRLS } from "@/lib/db/with-rls";
import { loadStudentProfile } from "@/lib/services/people/student-profile.loader";
import { teacherTeachesStudent } from "@/lib/services/people/student.service";
import { StudentProfile } from "@/components/students/student-profile";

export const metadata = { title: "Student" };

export default async function TeacherStudentPage({ params }: { params: Promise<{ studentId: string }> }) {
  const user = await requirePagePermission("teach:access");
  const { studentId } = await params;
  if (!z.uuid().safeParse(studentId).success) notFound();

  const result = await withRLS(user, async (tx) => {
    const data = await loadStudentProfile(tx, studentId);
    if (!data) return null;
    const teaches = user.teacherId ? await teacherTeachesStudent(tx, user.teacherId, studentId) : false;
    return { data, teaches };
  });
  if (!result) notFound();

  const canTeach = result.teaches || hasPermission(user.roles, "students:write", result.data.student.branchId);
  if (!canTeach) notFound();

  return <StudentProfile data={result.data} canTeach canManage={false} />;
}
