import "server-only";
import type { Db } from "@/lib/db/prisma";

export async function getPublicBranches(db: Db) {
  return db.branch.findMany({
    where: { isActive: true },
    orderBy: { name: "asc" },
    select: { id: true, name: true, city: true, address: true },
  });
}

export async function getTrialCourses(db: Db) {
  return db.course.findMany({
    where: { isActive: true, isTrialAvailable: true },
    orderBy: [{ track: "asc" }, { level: "asc" }],
    select: { id: true, name: true, slug: true, description: true, track: true, minAge: true, maxAge: true },
  });
}
