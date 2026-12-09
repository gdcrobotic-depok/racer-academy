import { branchWhere, requirePagePermission } from "@/lib/auth/guards";
import { withRLS } from "@/lib/db/with-rls";
import { listUpcomingSlotsForStaff } from "@/lib/services/crm/trial-scheduling.service";
import { dateKeyInZone, formatDate } from "@/lib/utils/dates";
import { SlotGeneratorForm, type GeneratorOptions } from "@/components/crm/slot-generator-form";
import { TrialSlotItem } from "@/components/crm/trial-slot-item";
import { PageHeader } from "@/components/layout/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export const metadata = { title: "Trial slots" };

export default async function TrialSlotsPage() {
  const user = await requirePagePermission("trial:schedule");
  const scope = branchWhere(user, "trial:schedule");
  const branchIdFilter = scope.branchId ? { id: scope.branchId } : {};

  const { slots, options } = await withRLS(user, async (tx) => {
    const [slots, branches, rooms, teachers, courses, kitTypes] = await Promise.all([
      listUpcomingSlotsForStaff(tx, scope),
      tx.branch.findMany({ where: { isActive: true, ...branchIdFilter }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
      tx.room.findMany({ where: { isActive: true, ...scope }, select: { id: true, name: true, branchId: true, capacity: true } }),
      // Explicit select: PIN/pay columns are not granted to the API role.
      tx.teacherProfile.findMany({
        where: { isActive: true },
        select: {
          id: true,
          user: { select: { fullName: true, roles: { where: { role: "TEACHER" }, select: { branchId: true } } } },
        },
      }),
      tx.course.findMany({ where: { isActive: true, isTrialAvailable: true }, select: { id: true, name: true } }),
      tx.kitType.findMany({ where: { isActive: true }, select: { id: true, name: true } }),
    ]);

    const options: GeneratorOptions = {
      branches,
      rooms,
      teachers: teachers.map((t) => ({
        id: t.id,
        name: t.user.fullName,
        branchIds: t.user.roles.map((r) => r.branchId).filter((id): id is string => id !== null),
      })),
      courses,
      kitTypes,
    };
    return { slots, options };
  });

  // Group by local day for a readable agenda.
  const days = new Map<string, typeof slots>();
  for (const slot of slots) {
    const key = dateKeyInZone(slot.startsAt, slot.branch.timezone);
    days.set(key, [...(days.get(key) ?? []), slot]);
  }

  return (
    <>
      <PageHeader title="Trial slots" description="Generate bookable free-trial times from teacher availability." />

      <div className="grid gap-6 xl:grid-cols-[24rem_1fr]">
        <Card className="h-fit">
          <CardHeader>
            <CardTitle>Generate slots</CardTitle>
          </CardHeader>
          <CardContent>
            <SlotGeneratorForm options={options} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Next 3 weeks</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-6">
            {days.size === 0 ? <p className="text-sm text-muted-foreground">No upcoming slots.</p> : null}
            {[...days.entries()].map(([key, daySlots]) => (
              <section key={key} className="grid gap-2">
                <h3 className="text-sm font-semibold">{formatDate(daySlots[0]!.startsAt, daySlots[0]!.branch.timezone, "en-GB")}</h3>
                <ul className="divide-y rounded-lg border">
                  {daySlots.map((s) => (
                    <TrialSlotItem key={s.id} slot={s} options={options} />
                  ))}
                </ul>
              </section>
            ))}
          </CardContent>
        </Card>
      </div>
    </>
  );
}
