import "server-only";
import type { Db } from "@/lib/db/prisma";
import { Errors } from "@/lib/utils/errors";
import type { CourseInput, CourseModuleInput, LessonInput } from "@/lib/validations/settings";

/**
 * Course catalogue and curriculum (SUPER_ADMIN; RLS courses_admin / course_modules_admin /
 * lessons_admin). Courses are deactivated, never deleted: batches, plans, leads and
 * progress point at them. total_sessions follows the number of lessons.
 */

export function slugify(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

export async function listCoursesAdmin(db: Db) {
  return db.course.findMany({
    orderBy: [{ isActive: "desc" }, { track: "asc" }, { level: "asc" }, { name: "asc" }],
    select: {
      id: true,
      code: true,
      slug: true,
      name: true,
      description: true,
      track: true,
      level: true,
      minAge: true,
      maxAge: true,
      sessionDurationMinutes: true,
      totalSessions: true,
      requiredKitTypeId: true,
      isTrialAvailable: true,
      isActive: true,
      requiredKitType: { select: { name: true } },
      _count: { select: { modules: true, batches: true, billingPlans: true } },
    },
  });
}

export async function listKitTypes(db: Db) {
  return db.kitType.findMany({ orderBy: { name: "asc" }, select: { id: true, code: true, name: true } });
}

export async function getCourseCurriculum(db: Db, courseId: string) {
  return db.course.findUnique({
    where: { id: courseId },
    select: {
      id: true,
      code: true,
      name: true,
      track: true,
      level: true,
      isActive: true,
      sessionDurationMinutes: true,
      totalSessions: true,
      modules: {
        orderBy: { sortOrder: "asc" },
        select: {
          id: true,
          sortOrder: true,
          title: true,
          description: true,
          lessons: {
            orderBy: { sortOrder: "asc" },
            select: {
              id: true,
              sortOrder: true,
              title: true,
              objectives: true,
              contentUrl: true,
              durationMinutes: true,
              _count: { select: { progress: true, sessions: true } },
            },
          },
        },
      },
    },
  });
}

// ── Course ──────────────────────────────────────────────────────────────────────

export async function saveCourse(db: Db, input: CourseInput) {
  const slug = input.slug || slugify(input.name);
  if (!slug) throw Errors.validation("Enter a slug", { slug: ["Required"] });

  const slugOwner = await db.course.findUnique({ where: { slug }, select: { id: true } });
  if (slugOwner && slugOwner.id !== input.courseId) throw Errors.validation("Slug already used", { slug: ["Another course uses this slug"] });

  if (input.requiredKitTypeId) {
    const kit = await db.kitType.findUnique({ where: { id: input.requiredKitTypeId }, select: { id: true } });
    if (!kit) throw Errors.validation("Kit type not found", { requiredKitTypeId: ["Not found"] });
  }

  const data = {
    name: input.name,
    slug,
    description: input.description || null,
    track: input.track,
    level: input.level,
    minAge: input.minAge,
    maxAge: input.maxAge,
    sessionDurationMinutes: input.sessionDurationMinutes,
    requiredKitTypeId: input.requiredKitTypeId ?? null,
    isTrialAvailable: input.isTrialAvailable,
    isActive: input.isActive,
  };

  if (input.courseId) {
    if (!input.isActive) {
      const live = await db.classBatch.count({ where: { courseId: input.courseId, status: { in: ["OPEN", "ONGOING"] } } });
      if (live > 0) throw Errors.conflict(`This course still has ${live} open class batch(es). Close them before deactivating.`);
    }
    // The code is immutable: it is part of every batch code.
    await db.course.update({ where: { id: input.courseId }, data });
    return { id: input.courseId };
  }

  const codeOwner = await db.course.findUnique({ where: { code: input.code! }, select: { id: true } });
  if (codeOwner) throw Errors.validation("Code already used", { code: ["Another course uses this code"] });
  return db.course.create({ data: { ...data, code: input.code! }, select: { id: true } });
}

/** total_sessions = number of lessons in the curriculum (NULL when there are none). */
async function syncTotalSessions(db: Db, courseId: string) {
  const lessons = await db.lesson.count({ where: { module: { courseId } } });
  await db.course.update({ where: { id: courseId }, data: { totalSessions: lessons || null } });
}

// ── Modules ─────────────────────────────────────────────────────────────────────

export async function saveModule(db: Db, input: CourseModuleInput) {
  const data = { title: input.title, description: input.description || null };
  if (input.moduleId) {
    const m = await db.courseModule.findUnique({ where: { id: input.moduleId }, select: { courseId: true } });
    if (!m || m.courseId !== input.courseId) throw Errors.notFound("Module");
    await db.courseModule.update({ where: { id: input.moduleId }, data });
    return { id: input.moduleId, courseId: input.courseId };
  }
  const last = await db.courseModule.aggregate({ where: { courseId: input.courseId }, _max: { sortOrder: true } });
  const created = await db.courseModule.create({
    data: { ...data, courseId: input.courseId, sortOrder: (last._max.sortOrder ?? 0) + 1 },
    select: { id: true },
  });
  return { id: created.id, courseId: input.courseId };
}

export async function deleteModule(db: Db, moduleId: string) {
  const m = await db.courseModule.findUnique({ where: { id: moduleId }, select: { courseId: true, _count: { select: { lessons: true } } } });
  if (!m) throw Errors.notFound("Module");
  if (m._count.lessons > 0) throw Errors.conflict("Delete or move its lessons first.");
  await db.courseModule.delete({ where: { id: moduleId } });
  return { courseId: m.courseId };
}

// ── Lessons ─────────────────────────────────────────────────────────────────────

export async function saveLesson(db: Db, input: LessonInput) {
  const module = await db.courseModule.findUnique({ where: { id: input.moduleId }, select: { courseId: true } });
  if (!module) throw Errors.notFound("Module");
  const data = {
    title: input.title,
    objectives: input.objectives || null,
    contentUrl: input.contentUrl || null,
    durationMinutes: input.durationMinutes,
  };
  if (input.lessonId) {
    const l = await db.lesson.findUnique({ where: { id: input.lessonId }, select: { moduleId: true } });
    if (!l || l.moduleId !== input.moduleId) throw Errors.notFound("Lesson");
    await db.lesson.update({ where: { id: input.lessonId }, data });
    return { id: input.lessonId, courseId: module.courseId };
  }
  const last = await db.lesson.aggregate({ where: { moduleId: input.moduleId }, _max: { sortOrder: true } });
  const created = await db.lesson.create({
    data: { ...data, moduleId: input.moduleId, sortOrder: (last._max.sortOrder ?? 0) + 1 },
    select: { id: true },
  });
  await syncTotalSessions(db, module.courseId);
  return { id: created.id, courseId: module.courseId };
}

export async function deleteLesson(db: Db, lessonId: string) {
  const l = await db.lesson.findUnique({
    where: { id: lessonId },
    select: { module: { select: { courseId: true } }, _count: { select: { progress: true, sessions: true, projects: true } } },
  });
  if (!l) throw Errors.notFound("Lesson");
  if (l._count.progress > 0 || l._count.sessions > 0) {
    throw Errors.conflict("Students have progress on this lesson or sessions are scheduled for it. Edit it instead of deleting.");
  }
  await db.lesson.delete({ where: { id: lessonId } });
  await syncTotalSessions(db, l.module.courseId);
  return { courseId: l.module.courseId };
}

// ── Ordering ────────────────────────────────────────────────────────────────────

/**
 * Swaps an item with its neighbour. sort_order is unique per parent, so the swap
 * parks the moving row on a temporary negative value first.
 */
export async function moveCurriculumItem(db: Db, input: { kind: "module" | "lesson"; id: string; direction: "up" | "down" }) {
  if (input.kind === "module") {
    const item = await db.courseModule.findUnique({ where: { id: input.id }, select: { id: true, courseId: true, sortOrder: true } });
    if (!item) throw Errors.notFound("Module");
    const neighbour = await db.courseModule.findFirst({
      where: { courseId: item.courseId, sortOrder: input.direction === "up" ? { lt: item.sortOrder } : { gt: item.sortOrder } },
      orderBy: { sortOrder: input.direction === "up" ? "desc" : "asc" },
      select: { id: true, sortOrder: true },
    });
    if (!neighbour) return { courseId: item.courseId };
    await db.courseModule.update({ where: { id: item.id }, data: { sortOrder: -1 } });
    await db.courseModule.update({ where: { id: neighbour.id }, data: { sortOrder: item.sortOrder } });
    await db.courseModule.update({ where: { id: item.id }, data: { sortOrder: neighbour.sortOrder } });
    return { courseId: item.courseId };
  }

  const item = await db.lesson.findUnique({
    where: { id: input.id },
    select: { id: true, moduleId: true, sortOrder: true, module: { select: { courseId: true } } },
  });
  if (!item) throw Errors.notFound("Lesson");
  const neighbour = await db.lesson.findFirst({
    where: { moduleId: item.moduleId, sortOrder: input.direction === "up" ? { lt: item.sortOrder } : { gt: item.sortOrder } },
    orderBy: { sortOrder: input.direction === "up" ? "desc" : "asc" },
    select: { id: true, sortOrder: true },
  });
  if (!neighbour) return { courseId: item.module.courseId };
  await db.lesson.update({ where: { id: item.id }, data: { sortOrder: -1 } });
  await db.lesson.update({ where: { id: neighbour.id }, data: { sortOrder: item.sortOrder } });
  await db.lesson.update({ where: { id: item.id }, data: { sortOrder: neighbour.sortOrder } });
  return { courseId: item.module.courseId };
}
