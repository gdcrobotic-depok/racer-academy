import "server-only";
import type { Db } from "@/lib/db/prisma";
import { addDaysToKey, addMonthsToKey, dateFromKey } from "@/lib/utils/dates";
import { Errors } from "@/lib/utils/errors";

/** Makes sure all 12 months of `year` exist (new months start OPEN). */
export async function ensureYearPeriods(db: Db, year: number) {
  for (let month = 1; month <= 12; month++) {
    const start = `${year}-${String(month).padStart(2, "0")}-01`;
    await db.fiscalPeriod.upsert({
      where: { year_month: { year, month } },
      update: {},
      create: { year, month, startDate: dateFromKey(start), endDate: dateFromKey(addDaysToKey(addMonthsToKey(start, 1), -1)) },
    });
  }
}

export async function listPeriods(db: Db, year: number) {
  return db.fiscalPeriod.findMany({
    where: { year },
    orderBy: { month: "asc" },
    select: {
      id: true,
      year: true,
      month: true,
      status: true,
      closedAt: true,
      closedBy: { select: { fullName: true } },
      _count: { select: { journalEntries: true } },
    },
  });
}

/**
 * OPEN → CLOSED (soft close: only finance manual adjustments) → LOCKED (no postings).
 * Reopening a CLOSED month is finance's call; unlocking needs SUPER_ADMIN.
 */
export async function changePeriodStatus(
  tx: Db,
  input: { periodId: string; action: "close" | "lock" | "reopen" | "unlock"; actorId: string; isSuperAdmin: boolean },
) {
  const p = await tx.fiscalPeriod.findUnique({ where: { id: input.periodId }, select: { status: true } });
  if (!p) throw Errors.notFound("Fiscal period");

  const transitions = {
    close: { from: "OPEN", to: "CLOSED" },
    lock: { from: "CLOSED", to: "LOCKED" },
    reopen: { from: "CLOSED", to: "OPEN" },
    unlock: { from: "LOCKED", to: "CLOSED" },
  } as const;
  const t = transitions[input.action];
  if (p.status !== t.from) throw Errors.conflict(`Only ${t.from.toLowerCase()} periods can ${input.action}.`);
  if (input.action === "unlock" && !input.isSuperAdmin) throw Errors.forbidden("Only a super admin can unlock a period.");

  await tx.fiscalPeriod.update({
    where: { id: input.periodId },
    data: {
      status: t.to,
      ...(t.to === "CLOSED" || t.to === "LOCKED" ? { closedAt: new Date(), closedById: input.actorId } : {}),
      ...(t.to === "OPEN" ? { closedAt: null, closedById: null } : {}),
    },
  });
}
