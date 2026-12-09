import "server-only";
import type { Db } from "@/lib/db/prisma";
import { env } from "@/lib/env";
import { dateKeyInZone, dateKeyOfDateColumn, formatDate, zonedTimeToUtc } from "@/lib/utils/dates";
import { formatIDR, toRupiah } from "@/lib/utils/money";
import { enqueueNotifications } from "@/lib/services/notifications/outbox.service";
import type { EnqueueInput, NotificationEventValue, TemplateVars } from "@/lib/services/notifications/types";
import { reminderSchedule } from "./invoice-math";

const ENTITY = "Invoice";
/** Reminders go out at 09:00 branch time. */
const REMINDER_MINUTE = 9 * 60;
/** Only these invoice events have email templates; the rest are WhatsApp-only. */
const EMAIL_EVENTS = new Set<NotificationEventValue>(["INVOICE_ISSUED", "INVOICE_OVERDUE", "PAYMENT_RECEIVED"]);

async function loadContext(tx: Db, invoiceId: string) {
  const inv = await tx.invoice.findUniqueOrThrow({
    where: { id: invoiceId },
    select: {
      id: true,
      number: true,
      branchId: true,
      total: true,
      amountPaid: true,
      creditedAmount: true,
      dueDate: true,
      publicToken: true,
      branch: { select: { timezone: true } },
      guardian: { select: { fullName: true, phone: true, email: true, whatsappOptIn: true, emailOptIn: true } },
      student: { select: { fullName: true } },
    },
  });
  const payload: TemplateVars = {
    parentName: inv.guardian.fullName,
    childName: inv.student?.fullName ?? "putra/putri Anda",
    invoiceNumber: inv.number,
    amount: formatIDR(toRupiah(inv.total) - toRupiah(inv.amountPaid) - toRupiah(inv.creditedAmount)),
    dueDate: formatDate(inv.dueDate, "UTC"),
    payUrl: `${env.APP_URL}/pay/${inv.publicToken}`,
  };
  return { inv, payload, tz: inv.branch.timezone };
}

function jobsFor(
  ctx: Awaited<ReturnType<typeof loadContext>>,
  event: NotificationEventValue,
  key: string,
  scheduledAt: Date,
  payload: TemplateVars,
): EnqueueInput[] {
  const { inv } = ctx;
  const base = { event, payload, scheduledAt, branchId: inv.branchId, entityType: ENTITY, entityId: inv.id };
  const jobs: EnqueueInput[] = [];
  if (inv.guardian.whatsappOptIn) {
    jobs.push({ ...base, channel: "WHATSAPP", recipient: inv.guardian.phone, dedupeKey: `inv:${inv.id}:${key}:wa` });
  }
  if (inv.guardian.email && inv.guardian.emailOptIn && EMAIL_EVENTS.has(event)) {
    jobs.push({ ...base, channel: "EMAIL", recipient: inv.guardian.email, dedupeKey: `inv:${inv.id}:${key}:email` });
  }
  return jobs;
}

/**
 * On issue: the invoice message now, plus the whole reminder plan (H-3, H-0, H+3, H+7 at
 * 09:00). Reminders are cancelled as soon as the invoice is paid or voided, so no
 * separate reminder cron is needed and no reminder is ever sent for a paid invoice.
 */
export async function enqueueInvoiceIssued(tx: Db, invoiceId: string) {
  const ctx = await loadContext(tx, invoiceId);
  const today = dateKeyInZone(new Date(), ctx.tz);

  const jobs = jobsFor(ctx, "INVOICE_ISSUED", "issued", new Date(), ctx.payload);
  for (const step of reminderSchedule(dateKeyOfDateColumn(ctx.inv.dueDate), today)) {
    if (step.dateKey <= today) continue; // today's nudge is the issue message itself
    jobs.push(...jobsFor(ctx, step.event, step.key, zonedTimeToUtc(step.dateKey, REMINDER_MINUTE, ctx.tz), ctx.payload));
  }
  await enqueueNotifications(tx, jobs);
}

export async function enqueuePaymentReceived(tx: Db, input: { invoiceId: string; paymentId: string; amount: number; paidAt: Date }) {
  const ctx = await loadContext(tx, input.invoiceId);
  const payload: TemplateVars = { ...ctx.payload, amount: formatIDR(input.amount), paidDate: formatDate(input.paidAt, ctx.tz) };
  await enqueueNotifications(tx, jobsFor(ctx, "PAYMENT_RECEIVED", `paid:${input.paymentId}`, new Date(), payload));
}
