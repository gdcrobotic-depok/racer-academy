import "server-only";
import type { Db } from "@/lib/db/prisma";
import { Errors } from "@/lib/utils/errors";

type BranchFilter = { branchId?: { in: string[] } };

/** RCR-{BRANCH}-0001 via the gap-free SQL sequence (03_module2.sql). */
export async function nextStudentCode(db: Db, branchId: string): Promise<string> {
  const rows = await db.$queryRaw<{ code: string }[]>`select public.next_student_code(${branchId}::uuid) as code`;
  const code = rows[0]?.code;
  if (!code) throw new Error("Could not allocate a student code");
  return code;
}

export async function listStudents(
  db: Db,
  opts: { branchFilter: BranchFilter; q?: string; status?: "ACTIVE" | "INACTIVE" | "GRADUATED"; page: number; pageSize: number },
) {
  const digits = opts.q?.replace(/\D/g, "").replace(/^0/, "");
  const where = {
    ...opts.branchFilter,
    deletedAt: null,
    ...(opts.status ? { status: opts.status } : {}),
    ...(opts.q
      ? {
          OR: [
            { fullName: { contains: opts.q, mode: "insensitive" as const } },
            { nickname: { contains: opts.q, mode: "insensitive" as const } },
            { studentCode: { contains: opts.q, mode: "insensitive" as const } },
            ...(digits && digits.length >= 4
              ? [{ guardians: { some: { guardian: { phone: { contains: digits } } } } }]
              : []),
          ],
        }
      : {}),
  };

  const [rows, total] = await Promise.all([
    db.student.findMany({
      where,
      orderBy: { fullName: "asc" },
      skip: (opts.page - 1) * opts.pageSize,
      take: opts.pageSize,
      select: {
        id: true,
        studentCode: true,
        fullName: true,
        nickname: true,
        status: true,
        dateOfBirth: true,
        branch: { select: { code: true } },
        guardians: {
          where: { isPrimary: true },
          take: 1,
          select: { guardian: { select: { fullName: true, phone: true } } },
        },
        enrollments: {
          where: { status: "ACTIVE" },
          select: { batch: { select: { code: true, course: { select: { name: true } } } } },
        },
      },
    }),
    db.student.count({ where }),
  ]);
  return { rows, total };
}

export async function getStudentDetail(db: Db, studentId: string) {
  return db.student.findFirst({
    where: { id: studentId, deletedAt: null },
    select: {
      id: true,
      branchId: true,
      studentCode: true,
      fullName: true,
      nickname: true,
      dateOfBirth: true,
      schoolName: true,
      gradeLevel: true,
      status: true,
      photoConsent: true,
      medicalNotes: true,
      createdAt: true,
      branch: { select: { name: true, timezone: true } },
      convertedFrom: { select: { id: true } },
      guardians: {
        orderBy: { isPrimary: "desc" },
        select: {
          relationship: true,
          isPrimary: true,
          isBillingContact: true,
          guardian: { select: { id: true, fullName: true, phone: true, email: true, userId: true } },
        },
      },
      enrollments: {
        orderBy: { startDate: "desc" },
        select: {
          id: true,
          status: true,
          startDate: true,
          batch: {
            select: {
              id: true,
              code: true,
              name: true,
              course: { select: { id: true, name: true } },
              schedules: { select: { dayOfWeek: true, startMinute: true, endMinute: true } },
            },
          },
          // Hidden by RLS for teachers (optional relation → null, safe).
          subscription: {
            select: {
              id: true,
              status: true,
              nextBillingDate: true,
              priceOverride: true,
              discountPercent: true,
              plan: { select: { name: true, cycle: true, price: true } },
              guardian: { select: { fullName: true } },
            },
          },
        },
      },
      invoices: {
        orderBy: { issueDate: "desc" },
        take: 10,
        select: { id: true, number: true, status: true, total: true, amountPaid: true, dueDate: true },
      },
      attendance: {
        orderBy: { createdAt: "desc" },
        take: 30,
        select: {
          id: true,
          status: true,
          method: true,
          checkInAt: true,
          session: { select: { startsAt: true, batch: { select: { code: true } } } },
        },
      },
      badges: {
        orderBy: { awardedAt: "desc" },
        select: {
          id: true,
          awardedAt: true,
          note: true,
          badge: { select: { name: true, category: true, tier: true, iconUrl: true } },
        },
      },
      submissions: {
        orderBy: { submittedAt: "desc" },
        take: 30,
        select: {
          id: true,
          status: true,
          score: true,
          attempt: true,
          workUrl: true,
          feedback: true,
          submittedAt: true,
          project: { select: { title: true, skillCategory: true, maxScore: true } },
        },
      },
      kitAssignments: {
        where: { returnedAt: null },
        select: { id: true, assignedAt: true, kit: { select: { serialNumber: true, kitType: { select: { name: true } } } } },
      },
    },
  });
}

/** Curriculum of the student's active courses merged with their progress. */
export async function getCourseProgress(db: Db, studentId: string, courseIds: string[]) {
  if (courseIds.length === 0) return [];

  const [courses, progress, milestones] = await Promise.all([
    db.course.findMany({
      where: { id: { in: courseIds } },
      select: {
        id: true,
        name: true,
        modules: {
          orderBy: { sortOrder: "asc" },
          select: { title: true, lessons: { orderBy: { sortOrder: "asc" }, select: { id: true, title: true } } },
        },
        milestones: { orderBy: { sortOrder: "asc" }, select: { id: true, title: true } },
        projects: { where: { isActive: true }, select: { id: true, title: true, skillCategory: true, maxScore: true } },
      },
    }),
    db.lessonProgress.findMany({ where: { studentId }, select: { lessonId: true, status: true } }),
    db.studentMilestone.findMany({ where: { studentId }, select: { milestoneId: true, achievedAt: true } }),
  ]);

  const statusByLesson = new Map(progress.map((p) => [p.lessonId, p.status]));
  const achieved = new Map(milestones.map((m) => [m.milestoneId, m.achievedAt]));

  return courses.map((c) => {
    const lessons = c.modules.flatMap((m) =>
      m.lessons.map((l) => ({ id: l.id, title: l.title, module: m.title, status: statusByLesson.get(l.id) ?? "NOT_STARTED" })),
    );
    return {
      id: c.id,
      name: c.name,
      lessons,
      completed: lessons.filter((l) => l.status === "COMPLETED").length,
      milestones: c.milestones.map((m) => ({ ...m, achievedAt: achieved.get(m.id) ?? null })),
      projects: c.projects,
    };
  });
}

/** True when the teacher runs a batch (or any session of it) the student is actively enrolled in. */
export async function teacherTeachesStudent(db: Db, teacherId: string, studentId: string): Promise<boolean> {
  const hit = await db.enrollment.findFirst({
    where: {
      studentId,
      status: { in: ["ACTIVE", "PAUSED"] },
      batch: { OR: [{ primaryTeacherId: teacherId }, { sessions: { some: { teacherId } } }] },
    },
    select: { id: true },
  });
  return Boolean(hit);
}

export async function getStudentBranchId(db: Db, studentId: string): Promise<string> {
  const s = await db.student.findUnique({ where: { id: studentId }, select: { branchId: true } });
  if (!s) throw Errors.notFound("Student");
  return s.branchId;
}
