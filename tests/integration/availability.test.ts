import { beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db/prisma";
import { getAvailability, replaceAvailability } from "@/lib/services/settings/availability.service";
import { createBranch, createTeacher, createUser, resetDatabase } from "./support/fixtures";
import { asUser } from "./support/rls";

/**
 * Teacher self-service availability: the teacher_availability_write policy lets a
 * teacher change only their own windows at branches where they teach, and the
 * service refuses windows that overlap the same teacher at another branch.
 */
type User = { id: string; email: string };
let w: {
  a: string;
  b: string;
  c: string;
  teacher: User & { teacherId: string };
  colleague: User & { teacherId: string };
  managerA: User;
};

const mon = (startTime: string, endTime: string) => ({ dayOfWeek: 1, startTime, endTime });

beforeAll(async () => {
  await resetDatabase();
  const [a, b, c] = await Promise.all([createBranch("AVA"), createBranch("AVB"), createBranch("AVC")]);
  const teacher = await createTeacher(a.id, "Multi Branch Teacher");
  await prisma.userRole.create({ data: { userId: teacher.user.id, role: "TEACHER", branchId: b.id } });
  const colleague = await createTeacher(a.id, "Colleague");
  const managerA = await createUser("Manager A", [{ role: "BRANCH_MANAGER", branchId: a.id }]);
  w = {
    a: a.id,
    b: b.id,
    c: c.id,
    teacher: { ...teacher.user, teacherId: teacher.teacherId },
    colleague: { ...colleague.user, teacherId: colleague.teacherId },
    managerA,
  };
});

describe("teacher self-service availability", () => {
  it("lets a teacher replace their own windows at a branch they teach at", async () => {
    await asUser(w.teacher, (tx) => replaceAvailability(tx, { teacherId: w.teacher.teacherId, branchId: w.a, windows: [mon("09:00", "12:00")] }));
    const rows = await asUser(w.teacher, (tx) => getAvailability(tx, w.teacher.teacherId, w.a));
    expect(rows.map((r) => [r.startMinute, r.endMinute])).toEqual([[540, 720]]);
  });

  it("rejects a window that overlaps their availability at another branch", async () => {
    await expect(
      asUser(w.teacher, (tx) => replaceAvailability(tx, { teacherId: w.teacher.teacherId, branchId: w.b, windows: [mon("11:00", "14:00")] })),
    ).rejects.toThrow(/Overlaps availability at AVA/);
    expect(await prisma.teacherAvailability.count({ where: { teacherId: w.teacher.teacherId, branchId: w.b } })).toBe(0);
  });

  it("allows touching windows at the other branch", async () => {
    await asUser(w.teacher, (tx) => replaceAvailability(tx, { teacherId: w.teacher.teacherId, branchId: w.b, windows: [mon("12:00", "15:00")] }));
    expect(await prisma.teacherAvailability.count({ where: { teacherId: w.teacher.teacherId } })).toBe(2);
  });

  it("checks the overlap for managers too, even though they cannot see the other branch", async () => {
    await prisma.teacherAvailability.deleteMany({ where: { teacherId: w.teacher.teacherId, branchId: w.a } });
    await asUser(w.teacher, (tx) => replaceAvailability(tx, { teacherId: w.teacher.teacherId, branchId: w.b, windows: [mon("12:00", "15:00")] }));
    await expect(
      asUser(w.managerA, (tx) => replaceAvailability(tx, { teacherId: w.teacher.teacherId, branchId: w.a, windows: [mon("14:00", "16:00")] })),
    ).rejects.toThrow(/AVB/);
    // ...and RLS still hides the other branch's rows from that manager.
    expect(await asUser(w.managerA, (tx) => getAvailability(tx, w.teacher.teacherId, w.b))).toEqual([]);
  });

  it("does not let a teacher write a colleague's windows", async () => {
    await prisma.teacherAvailability.create({
      data: { teacherId: w.colleague.teacherId, branchId: w.a, dayOfWeek: 3, startMinute: 600, endMinute: 720 },
    });
    // RLS: the colleague's rows are invisible to delete, and the insert fails the policy check.
    await expect(
      asUser(w.teacher, (tx) => replaceAvailability(tx, { teacherId: w.colleague.teacherId, branchId: w.a, windows: [mon("09:00", "10:00")] })),
    ).rejects.toThrow();
    const rows = await prisma.teacherAvailability.findMany({ where: { teacherId: w.colleague.teacherId }, select: { dayOfWeek: true } });
    expect(rows).toEqual([{ dayOfWeek: 3 }]);
  });

  it("refuses a branch where the teacher holds no TEACHER role", async () => {
    await expect(
      asUser(w.teacher, (tx) => replaceAvailability(tx, { teacherId: w.teacher.teacherId, branchId: w.c, windows: [mon("09:00", "10:00")] })),
    ).rejects.toThrow(/not assigned/);
  });
});
