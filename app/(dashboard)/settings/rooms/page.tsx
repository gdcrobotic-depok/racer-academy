import { branchWhere, requirePagePermission } from "@/lib/auth/guards";
import { withRLS } from "@/lib/db/with-rls";
import { listRooms } from "@/lib/services/settings/organisation.service";
import { RoomManager } from "@/components/settings/room-manager";
import { PageHeader } from "@/components/layout/page-header";

export const metadata = { title: "Rooms" };

export default async function RoomsPage() {
  const user = await requirePagePermission("classes:manage");
  const scope = branchWhere(user, "classes:manage");

  const [rooms, branches] = await withRLS(user, (tx) =>
    Promise.all([
      listRooms(tx, scope),
      tx.branch.findMany({
        where: { isActive: true, ...(scope.branchId ? { id: scope.branchId } : {}) },
        orderBy: { name: "asc" },
        select: { id: true, name: true, code: true },
      }),
    ]),
  );

  return (
    <>
      <PageHeader title="Rooms" description="Labs and classrooms. Capacity caps batch sizes and trial seats." />
      <RoomManager
        branches={branches}
        rooms={rooms.map((r) => ({
          id: r.id,
          branchId: r.branchId,
          branchCode: r.branch.code,
          name: r.name,
          capacity: r.capacity,
          isActive: r.isActive,
          upcoming: r._count.sessions,
        }))}
      />
    </>
  );
}
