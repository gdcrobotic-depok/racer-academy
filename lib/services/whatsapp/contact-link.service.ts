import "server-only";
import { prisma, type Db } from "@/lib/db/prisma";
import { phoneFromName, uniqueNameMatch } from "./contact-match";
import { matchContact } from "./inbox.service";
import { isLidContact, LID_PREFIX } from "./wa-engine-protocol";

/**
 * One chat per customer. WhatsApp often reports a sender as a hidden id ("lid:…") while
 * we write to their phone number. A WaContactLink ties the two: the hidden chat's
 * messages move to the phone's chat, and later ones are stored there directly.
 * Service connection: callers check permissions first.
 */

type LinkSource = "staff" | "auto_number" | "auto_name" | "wa_engine";

/** Where each chat id should be stored: the linked phone, else the id itself. */
export async function resolveChatIds(ids: string[]): Promise<Map<string, string>> {
  const lids = ids.filter(isLidContact);
  const out = new Map(ids.map((id) => [id, id]));
  if (lids.length === 0) return out;

  for (const link of await prisma.waContactLink.findMany({ where: { chatId: { in: lids }, phone: { not: null } } })) {
    out.set(link.chatId, link.phone!);
  }
  // Not a LID after all: a customer with a foreign number we already know.
  for (const id of lids) {
    const digits = id.slice(LID_PREFIX.length);
    if (out.get(id) !== id || digits.length > 13) continue;
    const match = await matchContact(prisma, `+${digits}`);
    if (match.guardianId || match.studentId || match.leadId) out.set(id, `+${digits}`);
  }
  return out;
}

/** Merges a hidden chat into a phone's chat. */
export async function linkChat(chatId: string, phone: string, opts: { source: LinkSource; userId: string | null }) {
  const match = await matchContact(prisma, phone);
  const known = match.guardianId || match.studentId || match.leadId;
  await prisma.$transaction(async (tx) => {
    const data = { phone, source: opts.source, linkedById: opts.userId };
    await tx.waContactLink.upsert({ where: { chatId }, create: { chatId, ...data }, update: data });
    await tx.whatsAppMessage.updateMany({
      where: { contactPhone: chatId },
      data: { contactPhone: phone, waChatId: chatId, ...(known ? match : {}) },
    });
    // Only one draft may be open per chat: the hidden chat's is the one answering the customer.
    const open = await tx.waAgentRun.count({ where: { contactPhone: chatId, status: "PENDING_APPROVAL" } });
    if (open) await tx.waAgentRun.updateMany({ where: { contactPhone: phone, status: "PENDING_APPROVAL" }, data: { status: "SUPERSEDED" } });
    await tx.waAgentRun.updateMany({ where: { contactPhone: chatId }, data: { contactPhone: phone, ...(known ? { branchId: match.branchId } : {}) } });
  });
}

/** Undoes a merge: the customer's own messages go back to the hidden chat and stay there. */
export async function unlinkChats(phone: string, userId: string): Promise<number> {
  return prisma.$transaction(async (tx) => {
    const rows = await tx.whatsAppMessage.findMany({
      where: { contactPhone: phone, waChatId: { not: null } },
      distinct: ["waChatId"],
      select: { waChatId: true },
    });
    for (const { waChatId } of rows) {
      const data = { phone: null, source: "staff", linkedById: userId };
      await tx.waContactLink.upsert({ where: { chatId: waChatId! }, create: { chatId: waChatId!, ...data }, update: data });
      await tx.whatsAppMessage.updateMany({
        where: { contactPhone: phone, waChatId },
        data: { contactPhone: waChatId!, waChatId: null, branchId: null, guardianId: null, studentId: null, leadId: null },
      });
    }
    // A draft may mix both people's messages: never leave it ready to send.
    await tx.waAgentRun.updateMany({
      where: { contactPhone: phone, status: { in: ["PENDING_APPROVAL", "ESCALATED"] } },
      data: { status: "SUPERSEDED" },
    });
    return rows.length;
  });
}

const RECENT_DAYS = 7;

/**
 * Links hidden chats on strong evidence only: WhatsApp shows the number itself as the
 * name, or the name is the full name of exactly one parent / lead whom we messaged in
 * the days before they wrote. Everything else is left to staff.
 */
export async function autoLinkChats(): Promise<number> {
  const chats = await prisma.whatsAppMessage.findMany({
    where: { direction: "INBOUND", contactPhone: { startsWith: LID_PREFIX }, contactName: { not: null } },
    orderBy: { createdAt: "desc" },
    distinct: ["contactPhone"],
    select: { contactPhone: true, contactName: true, createdAt: true },
  });
  if (chats.length === 0) return 0;

  const decided = new Set(
    (await prisma.waContactLink.findMany({ where: { chatId: { in: chats.map((c) => c.contactPhone) } }, select: { chatId: true } })).map((l) => l.chatId),
  );
  const [guardians, leads] = await Promise.all([
    prisma.guardian.findMany({ select: { fullName: true, phone: true } }),
    prisma.lead.findMany({ select: { parentName: true, parentPhone: true } }),
  ]);
  const people = [
    ...guardians.map((g) => ({ name: g.fullName, phone: g.phone })),
    ...leads.map((l) => ({ name: l.parentName, phone: l.parentPhone })),
  ];

  let linked = 0;
  for (const chat of chats) {
    if (decided.has(chat.contactPhone)) continue;
    const shown = phoneFromName(chat.contactName!);
    if (shown) {
      // Anyone can type a number as their name: a registered family's needs staff to confirm.
      const owner = await matchContact(prisma, shown);
      if (owner.guardianId || owner.studentId) continue;
      await linkChat(chat.contactPhone, shown, { source: "auto_number", userId: null });
      linked += 1;
      continue;
    }
    const phone = uniqueNameMatch(chat.contactName!, people);
    if (!phone) continue;
    const weWrote = await prisma.whatsAppMessage.findFirst({
      where: {
        contactPhone: phone,
        direction: "OUTBOUND",
        createdAt: { gte: new Date(chat.createdAt.getTime() - RECENT_DAYS * 86_400_000), lte: chat.createdAt },
      },
      select: { id: true },
    });
    if (!weWrote) continue;
    await linkChat(chat.contactPhone, phone, { source: "auto_name", userId: null });
    linked += 1;
  }
  return linked;
}

/** Customers with a similar name, for staff to confirm (run inside withRLS). */
export async function suggestLinks(tx: Db, chatId: string, names: (string | null)[]) {
  const name = names.find((n) => n && n.replace(/[^\p{L}]/gu, "").length >= 4)?.trim();
  const [guardians, leads] = await Promise.all([
    name ? tx.guardian.findMany({ where: { fullName: { contains: name, mode: "insensitive" } }, take: 4, select: { fullName: true, phone: true } }) : [],
    tx.lead.findMany({
      where: {
        OR: [
          ...(name ? [{ parentName: { contains: name, mode: "insensitive" as const } }] : []),
          { whatsappMessages: { some: { contactPhone: chatId } } },
        ],
      },
      take: 4,
      orderBy: { createdAt: "desc" },
      select: { parentName: true, parentPhone: true },
    }),
  ]);
  const byPhone = new Map<string, string>();
  for (const n of names) {
    const shown = n ? phoneFromName(n) : null;
    if (shown) byPhone.set(shown, "Nomor di WhatsApp");
  }
  for (const g of guardians) byPhone.set(g.phone, g.fullName);
  for (const l of leads) if (!byPhone.has(l.parentPhone)) byPhone.set(l.parentPhone, l.parentName);
  return [...byPhone].map(([phone, label]) => ({ phone, label })).slice(0, 4);
}

/**
 * Hidden ids that WA Engine now reports under a real number (see numbersForHiddenIds).
 * This is the provider's own mapping, so it is applied automatically, except where staff
 * already decided otherwise (split, or linked to another number).
 */
export async function linkReportedNumbers(numbers: Map<string, string>): Promise<number> {
  if (numbers.size === 0) return 0;
  const decided = await prisma.waContactLink.findMany({ where: { chatId: { in: [...numbers.keys()] } }, select: { chatId: true, phone: true } });
  const skip = new Set(decided.map((l) => l.chatId));
  for (const l of decided) {
    if (l.phone !== numbers.get(l.chatId)) console.warn(`[whatsapp] ${l.chatId}: WA Engine says ${numbers.get(l.chatId)}, kept ${l.phone ?? "split"}`);
  }

  let linked = 0;
  for (const [chatId, phone] of numbers) {
    if (skip.has(chatId)) continue;
    await linkChat(chatId, phone, { source: "wa_engine", userId: null });
    linked += 1;
  }
  return linked;
}
