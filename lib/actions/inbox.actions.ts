"use server";

import { revalidatePath } from "next/cache";
import { assertPermission, requirePermission } from "@/lib/auth/guards";
import { withRLS } from "@/lib/db/with-rls";
import { prisma } from "@/lib/db/prisma";
import { sendWhatsApp } from "@/lib/services/notifications/channels/whatsapp";
import { DeliveryError } from "@/lib/services/notifications/types";
import { markConversationRead, matchContact } from "@/lib/services/whatsapp/inbox.service";
import { closeAgentRuns, sendAgentRun } from "@/lib/services/whatsapp/agent/send";
import { linkChat, resolveChatIds, unlinkChats } from "@/lib/services/whatsapp/contact-link.service";
import { writeAudit } from "@/lib/utils/audit";
import { runAction, type ActionResult } from "@/lib/utils/action-result";
import { AppError, Errors } from "@/lib/utils/errors";
import { agentApproveSchema, agentRejectSchema, inboxLinkSchema, inboxMarkReadSchema, inboxReplySchema, inboxUnlinkSchema } from "@/lib/validations/inbox";

/**
 * Staff reply from the Inbox. Authorised on the contact's branch (latest visible
 * message, else whoever the number belongs to), sent right away, then logged.
 */
export async function sendInboxReplyAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requirePermission("inbox:access");
    const data = inboxReplySchema.parse(input);
    // A page opened before the chat was merged still has the hidden id.
    data.phone = (await resolveChatIds([data.phone])).get(data.phone)!;

    // The number's owner decides the branch; for unknown numbers fall back to the
    // thread the caller can see (read under RLS).
    const match = await matchContact(prisma, data.phone);
    const branchId =
      match.branchId ??
      (await withRLS(user, (tx) =>
        tx.whatsAppMessage.findFirst({
          where: { contactPhone: data.phone },
          orderBy: { createdAt: "desc" },
          select: { branchId: true },
        }),
      ))?.branchId ??
      null;
    assertPermission(user, "inbox:access", branchId ?? undefined);

    let providerMessageId: string;
    let status: string;
    try {
      ({ providerMessageId, status } = await sendWhatsApp({ to: data.phone, body: data.body, templateParams: [], locale: "id" }));
    } catch (error) {
      if (error instanceof DeliveryError) throw new AppError("CONFLICT", `WhatsApp not sent: ${error.message}`);
      throw error;
    }

    await withRLS(user, (tx) =>
      tx.whatsAppMessage.create({
        data: {
          ...match,
          branchId,
          direction: "OUTBOUND",
          source: "STAFF",
          contactPhone: data.phone,
          body: data.body,
          externalId: providerMessageId,
          status: status.slice(0, 30), // "queued" until the cron reads WA Engine's final status
          sentById: user.id,
        },
        select: { id: true },
      }),
    );

    // Staff answered themselves: any open AI draft for this chat is moot.
    await closeAgentRuns(data.phone, { actorId: user.id, status: "SUPERSEDED" });

    revalidatePath("/inbox");
  });
}

/** The chat must be visible to the caller (RLS), and they need rights on the customer's branch. */
async function assertChatAccess(user: Awaited<ReturnType<typeof requirePermission>>, chatId: string, phone: string) {
  const visible = await withRLS(user, (tx) =>
    tx.whatsAppMessage.findFirst({ where: { contactPhone: chatId }, select: { id: true } }),
  );
  if (!visible) throw Errors.notFound("Chat");
  const match = await matchContact(prisma, phone);
  assertPermission(user, "inbox:access", match.branchId ?? undefined);
  return match;
}

/** Merges a hidden-number chat into the customer's phone-number chat. */
export async function linkInboxChatAction(input: unknown): Promise<ActionResult<{ phone: string }>> {
  return runAction(async () => {
    const user = await requirePermission("inbox:access");
    const { chatId, phone } = inboxLinkSchema.parse(input);
    const match = await assertChatAccess(user, chatId, phone);
    await linkChat(chatId, phone, { source: "staff", userId: user.id });
    await writeAudit({ actorId: user.id, branchId: match.branchId, action: "whatsapp.link", entityType: "wa_contact_links", entityId: chatId, after: { phone } });
    revalidatePath("/inbox");
    return { phone };
  });
}

/** Undoes a wrong merge. */
export async function unlinkInboxChatAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requirePermission("inbox:access");
    const { phone } = inboxUnlinkSchema.parse(input);
    const match = await assertChatAccess(user, phone, phone);
    if ((await unlinkChats(phone, user.id)) === 0) throw Errors.conflict("This chat is not merged.");
    await writeAudit({ actorId: user.id, branchId: match.branchId, action: "whatsapp.unlink", entityType: "wa_contact_links", entityId: phone });
    revalidatePath("/inbox");
  });
}

/** Reads an AI draft the caller may see (RLS) and checks their branch rights. */
async function loadVisibleRun(user: Awaited<ReturnType<typeof requirePermission>>, runId: string) {
  const run = await withRLS(user, (tx) =>
    tx.waAgentRun.findUnique({ where: { id: runId }, select: { id: true, branchId: true, contactPhone: true } }),
  );
  if (!run) throw Errors.notFound("Draft");
  assertPermission(user, "inbox:access", run.branchId ?? undefined);
  return run;
}

/** Sends an AI draft, as written or edited by staff. Pending actions (trial booking) run first. */
export async function approveAgentDraftAction(input: unknown): Promise<ActionResult<{ actions: string[] }>> {
  return runAction(async () => {
    const user = await requirePermission("inbox:access");
    const data = agentApproveSchema.parse(input);
    const run = await loadVisibleRun(user, data.runId);
    const res = await sendAgentRun(run.id, { actorId: user.id, body: data.body });
    revalidatePath("/inbox");
    return { actions: res.actions };
  });
}

export async function rejectAgentDraftAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requirePermission("inbox:access");
    const { runId } = agentRejectSchema.parse(input);
    const run = await loadVisibleRun(user, runId);
    const closed = await closeAgentRuns(run.contactPhone, { actorId: user.id, status: "REJECTED", runId: run.id });
    if (closed === 0) throw Errors.conflict("This draft was already handled.");
    revalidatePath("/inbox");
  });
}

export async function markInboxReadAction(input: unknown): Promise<ActionResult<{ updated: number }>> {
  return runAction(async () => {
    const user = await requirePermission("inbox:access");
    const { phone } = inboxMarkReadSchema.parse(input);
    const updated = await withRLS(user, (tx) => markConversationRead(tx, phone));
    if (updated) revalidatePath("/inbox");
    return { updated };
  });
}
