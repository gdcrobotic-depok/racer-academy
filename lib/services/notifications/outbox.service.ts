import "server-only";
import type { Db } from "@/lib/db/prisma";
import type { EnqueueInput, NotificationEventValue } from "./types";

/**
 * Transactional outbox: call inside the same transaction as the business change, so a
 * message is queued if and only if the change commits. Duplicate dedupe keys are ignored.
 */
export async function enqueueNotifications(db: Db, jobs: EnqueueInput[]): Promise<number> {
  if (jobs.length === 0) return 0;

  const result = await db.notificationJob.createMany({
    data: jobs.map((j) => ({
      event: j.event,
      channel: j.channel,
      recipient: j.recipient,
      payload: j.payload,
      dedupeKey: j.dedupeKey,
      branchId: j.branchId,
      scheduledAt: j.scheduledAt ?? new Date(),
      entityType: j.entityType,
      entityId: j.entityId,
    })),
    skipDuplicates: true,
  });
  return result.count;
}

/** Cancels messages still waiting to be sent (e.g. reminders for a cancelled trial). */
export async function cancelQueuedNotifications(
  db: Db,
  entityType: string,
  entityId: string,
  events?: NotificationEventValue[],
): Promise<number> {
  const result = await db.notificationJob.updateMany({
    where: { entityType, entityId, status: "QUEUED", ...(events ? { event: { in: events } } : {}) },
    data: { status: "CANCELLED" },
  });
  return result.count;
}
