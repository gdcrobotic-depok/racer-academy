import "server-only";
import type { Db } from "@/lib/db/prisma";

// Prisma's `not` / `notIn` on a nullable column also drops NULL rows, so every
// "not X" filter below spells out the NULL case explicitly.
const notCash = { OR: [{ cashFlowCategory: null }, { cashFlowCategory: { not: "CASH_EQUIVALENT" as const } }] };

/** Accounts a bill line may use: postable expenses first, then non-cash assets bought from vendors (equipment, prepaid rent, kit stock). */
export async function billAccountOptions(db: Db) {
  const rows = await db.account.findMany({
    where: {
      isPostable: true,
      isActive: true,
      OR: [
        { type: "EXPENSE" },
        {
          type: "ASSET",
          subtype: { in: ["CURRENT_ASSET", "FIXED_ASSET"] },
          AND: [notCash, { OR: [{ systemKey: null }, { systemKey: { notIn: ["AR_TUITION", "TAX_PREPAID"] } }] }],
        },
      ],
    },
    orderBy: { code: "asc" },
    select: { id: true, code: true, name: true, type: true },
  });
  return rows
    .sort((a, b) => Number(a.type !== "EXPENSE") - Number(b.type !== "EXPENSE") || a.code.localeCompare(b.code))
    .map((a) => ({ id: a.id, label: `${a.code} · ${a.name}` }));
}

/** Counter accounts for a bank adjustment: any postable, active, non-cash account (fees, interest, corrections). */
export async function counterAccountOptions(db: Db) {
  const rows = await db.account.findMany({
    where: { isPostable: true, isActive: true, ...notCash },
    orderBy: { code: "asc" },
    select: { id: true, code: true, name: true },
  });
  return rows.map((a) => ({ id: a.id, label: `${a.code} · ${a.name}` }));
}
