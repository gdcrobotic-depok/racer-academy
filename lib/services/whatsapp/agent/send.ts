import "server-only";
import { prisma } from "@/lib/db/prisma";
import { bookTrial } from "@/lib/services/crm/trial-scheduling.service";
import { sendWhatsApp } from "@/lib/services/notifications/channels/whatsapp";
import { DeliveryError } from "@/lib/services/notifications/types";
import { AppError, Errors } from "@/lib/utils/errors";
import { matchContact } from "../inbox.service";
import type { PendingAction } from "./tools";

const OPEN = ["PENDING_APPROVAL", "ESCALATED"] as const;

/**
 * Sends an agent draft: approved by staff (actorId set, optional edited text) or by
 * autopilot (actorId null). Service connection; callers check permissions first.
 *
 * Order matters: the run is claimed first (two clicks cannot send twice), then side
 * effects run (a trial booking that fails puts the draft back and sends nothing, so
 * the parent is never told "booked" for a slot that filled up), then the message goes.
 */
export async function sendAgentRun(runId: string, opts: { actorId: string | null; body?: string; auto?: boolean }) {
  const run = await prisma.waAgentRun.findUnique({
    where: { id: runId },
    select: { id: true, status: true, contactPhone: true, branchId: true, draftBody: true, pendingActions: true },
  });
  if (!run) throw Errors.notFound("Draft");
  if (!(OPEN as readonly string[]).includes(run.status)) throw Errors.conflict("This draft was already handled.");

  const body = (opts.body ?? run.draftBody ?? "").trim();
  if (!body) throw Errors.validation("The reply is empty.", { body: ["Write a reply"] });
  if (body.length > 4000) throw Errors.validation("The reply is too long.", { body: ["At most 4000 characters"] });

  const claimed = await prisma.waAgentRun.updateMany({
    where: { id: run.id, status: run.status },
    data: { status: opts.auto ? "AUTO_SENT" : "APPROVED_SENT", draftBody: body, decidedById: opts.actorId, decidedAt: new Date() },
  });
  if (claimed.count === 0) throw Errors.conflict("This draft was already handled.");

  const actions = (Array.isArray(run.pendingActions) ? run.pendingActions : []) as unknown as PendingAction[];
  const done: string[] = [];
  try {
    for (const action of actions) {
      if (action.type === "book_trial") {
        await prisma.$transaction((tx) =>
          bookTrial(tx, { leadId: action.leadId, slotId: action.slotId, actorId: opts.actorId, minLeadMinutes: 0 }),
        );
        done.push(`Trial booked: ${action.label}`);
      }
    }
  } catch (error) {
    // Nothing was sent: give the draft back so staff can pick another slot or edit it.
    await prisma.waAgentRun.update({
      where: { id: run.id },
      data: { status: run.status, decidedById: null, decidedAt: null, error: `Not sent: ${(error as Error).message}`.slice(0, 1000) },
    });
    if (error instanceof AppError) throw new AppError(error.code, `Not sent: ${error.message}`);
    throw error;
  }

  let sent: { providerMessageId: string; status: string };
  try {
    sent = await sendWhatsApp({ to: run.contactPhone, body, templateParams: [], locale: "id" });
  } catch (error) {
    const msg = `${done.length ? `${done.join("; ")}. ` : ""}WhatsApp not sent: ${(error as Error).message}`;
    await prisma.waAgentRun.update({ where: { id: run.id }, data: { status: "FAILED", error: msg.slice(0, 1000) } });
    if (error instanceof DeliveryError) throw new AppError("CONFLICT", msg);
    throw error;
  }

  const match = await matchContact(prisma, run.contactPhone);
  await prisma.whatsAppMessage.create({
    data: {
      ...match,
      branchId: run.branchId ?? match.branchId,
      direction: "OUTBOUND",
      source: "AGENT",
      contactPhone: run.contactPhone,
      body,
      externalId: sent.providerMessageId,
      status: sent.status.slice(0, 30),
      sentById: opts.actorId,
      agentRunId: run.id,
    },
  });
  if (match.leadId) {
    await prisma.lead.update({ where: { id: match.leadId }, data: { lastContactedAt: new Date() } });
  }
  if (done.length) {
    await prisma.waAgentRun.update({ where: { id: run.id }, data: { error: null } });
  }
  return { status: sent.status, actions: done };
}

/** Staff dismissed the draft (or answered themselves). */
export async function closeAgentRuns(contactPhone: string, opts: { actorId: string; status: "REJECTED" | "SUPERSEDED"; runId?: string }) {
  const res = await prisma.waAgentRun.updateMany({
    where: { contactPhone, status: { in: [...OPEN] }, ...(opts.runId ? { id: opts.runId } : {}) },
    data: { status: opts.status, decidedById: opts.actorId, decidedAt: new Date() },
  });
  return res.count;
}
