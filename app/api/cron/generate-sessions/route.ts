import { NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { generateSessionsForBatch } from "@/lib/services/operations/session-generator";
import { isAuthorizedCron } from "@/lib/utils/cron-auth";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const HORIZON_WEEKS = 8;

/** Daily: keeps every open/ongoing batch scheduled 8 weeks ahead. */
export async function GET(request: Request) {
  if (!isAuthorizedCron(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const batches = await prisma.classBatch.findMany({
    where: { status: { in: ["OPEN", "ONGOING"] } },
    select: { id: true, code: true },
  });

  let created = 0;
  const conflicts: { batch: string; startsAt: string; reason: string }[] = [];
  const failures: string[] = [];

  for (const batch of batches) {
    try {
      const result = await prisma.$transaction((tx) => generateSessionsForBatch(tx, batch.id, HORIZON_WEEKS));
      created += result.created;
      conflicts.push(...result.conflicts.map((c) => ({ batch: batch.code, ...c })));
    } catch (error) {
      console.error(`[cron:generate-sessions] ${batch.code}`, error);
      failures.push(batch.code);
    }
  }

  return NextResponse.json({ batches: batches.length, created, conflicts, failures });
}
