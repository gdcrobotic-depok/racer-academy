import "server-only";
import type { Db } from "@/lib/db/prisma";
import { toE164 } from "@/lib/utils/phone";
import { Errors } from "@/lib/utils/errors";
import type { BranchInput, RoomInput } from "@/lib/validations/settings";

type BranchFilter = { branchId?: { in: string[] } };

// ── Branches (SUPER_ADMIN; RLS branches_admin) ──────────────────────────────────

export async function listBranches(db: Db) {
  return db.branch.findMany({
    orderBy: [{ isActive: "desc" }, { name: "asc" }],
    select: {
      id: true,
      code: true,
      name: true,
      city: true,
      address: true,
      phone: true,
      email: true,
      timezone: true,
      isActive: true,
      _count: { select: { rooms: true, students: { where: { status: "ACTIVE" } }, batches: { where: { status: { in: ["OPEN", "ONGOING"] } } } } },
    },
  });
}

export async function saveBranch(db: Db, input: BranchInput) {
  const data = {
    name: input.name,
    city: input.city || null,
    address: input.address || null,
    phone: input.phone ? toE164(input.phone) : null,
    email: input.email || null,
    timezone: input.timezone,
    isActive: input.isActive,
  };

  if (input.branchId) {
    if (!input.isActive) {
      const live = await db.classBatch.count({ where: { branchId: input.branchId, status: { in: ["OPEN", "ONGOING"] } } });
      if (live > 0) throw Errors.conflict(`This branch still has ${live} open class batch(es). Close them before deactivating.`);
    }
    // The code is immutable: it is printed on invoice/journal numbers and kiosk URLs.
    await db.branch.update({ where: { id: input.branchId }, data });
    return { id: input.branchId };
  }
  return db.branch.create({ data: { ...data, code: input.code! }, select: { id: true } });
}

// ── Rooms (branch managers for their branch; RLS rooms_manager_write) ───────────

export async function listRooms(db: Db, branchFilter: BranchFilter) {
  return db.room.findMany({
    where: branchFilter,
    orderBy: [{ branch: { name: "asc" } }, { name: "asc" }],
    select: {
      id: true,
      name: true,
      capacity: true,
      isActive: true,
      branchId: true,
      branch: { select: { code: true, name: true } },
      _count: { select: { sessions: { where: { status: "SCHEDULED", startsAt: { gte: new Date() } } } } },
    },
  });
}

export async function saveRoom(db: Db, input: RoomInput) {
  if (input.roomId) {
    const room = await db.room.findUnique({ where: { id: input.roomId }, select: { branchId: true } });
    if (!room) throw Errors.notFound("Room");
    if (room.branchId !== input.branchId) throw Errors.validation("A room cannot move to another branch.");

    const biggest = await db.classBatch.findFirst({
      where: { defaultRoomId: input.roomId, status: { in: ["PLANNED", "OPEN", "ONGOING"] } },
      orderBy: { capacity: "desc" },
      select: { capacity: true, code: true },
    });
    if (biggest && biggest.capacity > input.capacity) {
      throw Errors.validation(`Batch ${biggest.code} uses this room for ${biggest.capacity} students`, { capacity: [`At least ${biggest.capacity}`] });
    }
    if (!input.isActive) {
      const upcoming = await db.classSession.count({ where: { roomId: input.roomId, status: "SCHEDULED", startsAt: { gte: new Date() } } });
      if (upcoming > 0) throw Errors.conflict(`${upcoming} upcoming session(s) are scheduled in this room. Move them first.`);
    }
    await db.room.update({ where: { id: input.roomId }, data: { name: input.name, capacity: input.capacity, isActive: input.isActive } });
    return { id: input.roomId };
  }
  return db.room.create({
    data: { branchId: input.branchId, name: input.name, capacity: input.capacity, isActive: input.isActive },
    select: { id: true },
  });
}
