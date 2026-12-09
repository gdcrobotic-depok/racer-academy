import "server-only";
import { prisma } from "@/lib/db/prisma";
import { sendEmail } from "./channels/email";
import { recordNotificationMessage } from "@/lib/services/whatsapp/inbox.service";
import { sendWhatsApp } from "./channels/whatsapp";
import { placeholderNames, renderTemplate, TemplateError, textToHtml } from "./render-template";
import { findDefaultTemplate, type TemplateDefinition } from "./templates";
import { DeliveryError, type NotificationChannelValue, type NotificationEventValue, type TemplateVars } from "./types";

interface ClaimedJob {
  id: string;
  event: NotificationEventValue;
  channel: NotificationChannelValue;
  recipient: string;
  payload: TemplateVars;
  attempts: number;
  maxAttempts: number;
  dedupeKey: string;
  branchId: string | null;
}

/** A job stuck in SENDING longer than this (crashed worker) is picked up again. */
const STALE_LOCK_MINUTES = 10;
const CONCURRENCY = 5;

/**
 * Claims due jobs with FOR UPDATE SKIP LOCKED, so overlapping cron runs or several
 * instances never send the same message twice, then delivers them.
 */
export async function dispatchDueNotifications(opts: { batchSize?: number } = {}) {
  const batchSize = opts.batchSize ?? 50;

  const jobs = await prisma.$queryRaw<ClaimedJob[]>`
    update notification_jobs j
       set status = 'SENDING', locked_at = now(), attempts = j.attempts + 1
     where j.id in (
             select id from notification_jobs
              where (status = 'QUEUED' and scheduled_at <= now())
                 or (status = 'SENDING' and locked_at < now() - make_interval(mins => ${STALE_LOCK_MINUTES}::int))
              order by scheduled_at
              limit ${batchSize}::int
                for update skip locked)
    returning j.id, j.event::text as event, j.channel::text as channel, j.recipient, j.payload,
              j.attempts, j.max_attempts as "maxAttempts", j.dedupe_key as "dedupeKey",
              j.branch_id as "branchId"`;

  const templateCache = new Map<string, TemplateDefinition | null>();
  const summary = { claimed: jobs.length, sent: 0, retrying: 0, failed: 0 };

  for (let i = 0; i < jobs.length; i += CONCURRENCY) {
    const results = await Promise.all(jobs.slice(i, i + CONCURRENCY).map((job) => deliver(job, templateCache)));
    for (const r of results) summary[r] += 1;
  }

  return summary;
}

async function deliver(
  job: ClaimedJob,
  cache: Map<string, TemplateDefinition | null>,
): Promise<"sent" | "retrying" | "failed"> {
  try {
    const template = await resolveTemplate(job.event, job.channel, cache);
    if (!template) throw new TemplateError(`No template for ${job.event}/${job.channel}`);

    const body = renderTemplate(template.body, job.payload);
    let providerMessageId: string;

    if (job.channel === "WHATSAPP") {
      let status: string;
      ({ providerMessageId, status } = await sendWhatsApp({
        to: job.recipient,
        body,
        templateName: template.providerTemplateName,
        templateParams: placeholderNames(template.body).map((name) => job.payload[name] ?? ""),
        locale: template.locale,
      }));
      // Show automated messages in the Inbox thread too. Never fail a delivered job over the log.
      await recordNotificationMessage({
        jobId: job.id,
        branchId: job.branchId,
        phone: job.recipient,
        body,
        providerMessageId,
        status,
      }).catch((error) => console.error(`[notifications] job ${job.id} sent but not logged to inbox:`, error));
    } else if (job.channel === "EMAIL") {
      ({ providerMessageId } = await sendEmail({
        to: job.recipient,
        subject: renderTemplate(template.subject ?? "RACER Academy", job.payload),
        text: body,
        html: textToHtml(body),
        idempotencyKey: job.dedupeKey,
      }));
    } else {
      throw new DeliveryError(`Channel ${job.channel} is not supported yet`, true);
    }

    await prisma.notificationJob.update({
      where: { id: job.id },
      data: { status: "SENT", sentAt: new Date(), providerMessageId, lastError: null, lockedAt: null },
    });
    return "sent";
  } catch (error) {
    const permanent = error instanceof TemplateError || (error instanceof DeliveryError && error.permanent);
    const exhausted = job.attempts >= job.maxAttempts;
    const message = error instanceof Error ? error.message : String(error);

    if (permanent || exhausted) {
      console.error(`[notifications] job ${job.id} failed permanently: ${message}`);
      await prisma.notificationJob.update({
        where: { id: job.id },
        data: { status: "FAILED", lastError: message.slice(0, 1000), lockedAt: null },
      });
      return "failed";
    }

    // Exponential backoff: 2, 4, 8, 16 … minutes, capped at 1 hour.
    const delayMinutes = Math.min(2 ** job.attempts, 60);
    await prisma.notificationJob.update({
      where: { id: job.id },
      data: {
        status: "QUEUED",
        scheduledAt: new Date(Date.now() + delayMinutes * 60_000),
        lastError: message.slice(0, 1000),
        lockedAt: null,
      },
    });
    return "retrying";
  }
}

async function resolveTemplate(
  event: NotificationEventValue,
  channel: NotificationChannelValue,
  cache: Map<string, TemplateDefinition | null>,
  locale = "id",
): Promise<TemplateDefinition | null> {
  const key = `${event}:${channel}:${locale}`;
  if (cache.has(key)) return cache.get(key)!;

  const row = await prisma.notificationTemplate.findFirst({
    where: { event, channel, locale, isActive: true },
    select: { subject: true, body: true, providerTemplateName: true },
  });

  const template: TemplateDefinition | null = row
    ? {
        event,
        channel,
        locale,
        subject: row.subject ?? undefined,
        body: row.body,
        providerTemplateName: row.providerTemplateName ?? undefined,
      }
    : (findDefaultTemplate(event, channel, locale) ?? null);

  cache.set(key, template);
  return template;
}
