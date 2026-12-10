import "server-only";
import { prisma, type Db } from "@/lib/db/prisma";
import { autoLinkChats, linkReportedNumbers, resolveChatIds } from "./contact-link.service";
import { numbersForHiddenIds } from "./contact-match";
import { listWaEngineMessages } from "./wa-engine";
import { isLidContact, isOwnNumber, isPermanentSendError, type WaEngineMessage } from "./wa-engine-protocol";

export interface ContactMatch {
  branchId: string | null;
  guardianId: string | null;
  studentId: string | null;
  leadId: string | null;
}

const NO_MATCH: ContactMatch = { branchId: null, guardianId: null, studentId: null, leadId: null };

/**
 * Who a contact belongs to: a guardian first, then a student with their own login,
 * then the newest lead. A LID contact (no real number) can only be known through an
 * earlier link, e.g. the AI agent created a lead for it, so we reuse the last
 * message of that chat that carries one. Runs on whatever connection it is given.
 */
export async function matchContact(db: Db, phone: string): Promise<ContactMatch> {
  if (isLidContact(phone)) {
    const linked = await db.whatsAppMessage.findFirst({
      where: { contactPhone: phone, OR: [{ guardianId: { not: null } }, { studentId: { not: null } }, { leadId: { not: null } }] },
      orderBy: { createdAt: "desc" },
      select: { branchId: true, guardianId: true, studentId: true, leadId: true },
    });
    return linked ?? NO_MATCH;
  }

  const guardian = await db.guardian.findFirst({
    where: { phone },
    orderBy: { createdAt: "asc" },
    select: { id: true, branchId: true },
  });
  if (guardian) return { branchId: guardian.branchId, guardianId: guardian.id, studentId: null, leadId: null };

  const student = await db.student.findFirst({
    where: { user: { phone }, deletedAt: null },
    select: { id: true, branchId: true },
  });
  if (student) return { branchId: student.branchId, guardianId: null, studentId: student.id, leadId: null };

  const lead = await db.lead.findFirst({
    where: { parentPhone: phone },
    orderBy: { createdAt: "desc" },
    select: { id: true, branchId: true },
  });
  if (lead) return { branchId: lead.branchId, guardianId: null, studentId: null, leadId: lead.id };

  return NO_MATCH;
}

/** Points every message of a chat at a newly known owner (e.g. a lead the agent created). */
export async function linkContact(db: Db, contactId: string, match: ContactMatch) {
  await db.whatsAppMessage.updateMany({ where: { contactPhone: contactId }, data: match });
}

/**
 * Pulls the latest inbound messages from WA Engine into whatsapp_messages.
 * WA Engine has no "since" cursor, so we read the newest `limit` and skip ids we
 * already have; run it often enough that fewer than `limit` arrive between runs.
 */
export async function syncInboundWhatsApp(opts: { limit?: number } = {}) {
  const messages = await listWaEngineMessages({ direction: "incoming", limit: opts.limit ?? 100 });
  if (messages.length === 0) return { fetched: 0, stored: 0, linkedByNumber: 0 };

  const knownRows = await prisma.whatsAppMessage.findMany({
    where: { externalId: { in: messages.map((m) => `wae-in-${m.externalId}`) } },
    select: { externalId: true, contactPhone: true, waChatId: true },
  });
  const known = new Set(knownRows.map((r) => r.externalId));

  // Messages we stored under a hidden id that WA Engine now reports under a real number.
  const storedIds = new Map(knownRows.map((r) => [r.externalId, r.waChatId ?? r.contactPhone]));
  const linkedByNumber = await linkReportedNumbers(
    numbersForHiddenIds(messages.map((m) => ({ storedId: storedIds.get(`wae-in-${m.externalId}`) ?? null, reported: m.contactPhone }))),
  ).catch((error) => {
    console.error("[whatsapp] linking reported numbers failed", error);
    return 0;
  });

  const fresh = messages.filter((m) => m.direction === "incoming" && !known.has(`wae-in-${m.externalId}`));
  const matches = new Map<string, ContactMatch>();
  // A hidden id that is linked to a customer's number goes straight into that chat.
  const chatIds = await resolveChatIds([...new Set(fresh.map((m) => m.contactPhone))]);
  for (const phone of new Set(chatIds.values())) {
    matches.set(phone, await matchContact(prisma, phone));
  }

  const result = await prisma.whatsAppMessage.createMany({
    data: fresh.map((m) => ({
      ...matches.get(chatIds.get(m.contactPhone)!)!,
      direction: "INBOUND" as const,
      source: "PROVIDER" as const,
      contactPhone: chatIds.get(m.contactPhone)!,
      waChatId: isLidContact(m.contactPhone) && !isLidContact(chatIds.get(m.contactPhone)!) ? m.contactPhone : null,
      contactName: m.contactName,
      body: m.body.slice(0, 4096),
      externalId: `wae-in-${m.externalId}`,
      status: m.status,
      createdAt: m.createdAt,
      mediaMime: m.media?.mime ?? null,
      mediaFilename: m.media?.filename ?? null,
      mediaSize: m.media?.size ?? null,
    })),
    skipDuplicates: true,
  });

  // Messages imported before attachments were tracked get their media info now.
  const backfill = messages.filter((m) => m.media && known.has(`wae-in-${m.externalId}`));
  for (const m of backfill) {
    await prisma.whatsAppMessage.updateMany({
      where: { externalId: `wae-in-${m.externalId}`, mediaMime: null },
      data: { mediaMime: m.media!.mime, mediaFilename: m.media!.filename, mediaSize: m.media!.size },
    });
  }

  return { fetched: messages.length, stored: result.count, linkedByNumber };
}

/** Leaves the app time to record its own sends before the sync looks at them. */
const OUTBOUND_IMPORT_DELAY_MS = 3 * 60_000;
/** A message with the same text to the same chat this close to one we have is the same send. */
const SAME_TEXT_WINDOW_MS = 48 * 3600_000;

/**
 * Messages sent through WA Engine without the app (e.g. straight from the WA Engine
 * connector) become staff replies in the chat, so the thread is complete and the AI
 * agent sees the chat as answered. Skipped: ids we already stored (wae-<id>), sends to
 * our own number, and the same text to the same chat that we already logged nearby
 * (a notification WA Engine reports twice).
 */
export async function importOutboundMessages(messages: WaEngineMessage[]): Promise<number> {
  const cutoff = Date.now() - OUTBOUND_IMPORT_DELAY_MS;
  const candidates = messages.filter(
    (m) => m.direction === "outgoing" && m.createdAt.getTime() < cutoff && !isOwnNumber(m.contactPhone, m.senderPhone),
  );
  if (candidates.length === 0) return 0;

  const stored = new Set(
    (
      await prisma.whatsAppMessage.findMany({
        where: { externalId: { in: candidates.map((m) => `wae-${m.externalId}`) } },
        select: { externalId: true },
      })
    ).map((r) => r.externalId),
  );
  const fresh = candidates.filter((m) => !stored.has(`wae-${m.externalId}`));
  if (fresh.length === 0) return 0;

  const chatIds = await resolveChatIds([...new Set(fresh.map((m) => m.contactPhone))]);
  let imported = 0;
  for (const m of fresh) {
    const contactPhone = chatIds.get(m.contactPhone)!;
    const sameText = await prisma.whatsAppMessage.findFirst({
      where: {
        contactPhone,
        direction: "OUTBOUND",
        body: m.body.slice(0, 4096),
        createdAt: { gte: new Date(m.createdAt.getTime() - SAME_TEXT_WINDOW_MS), lte: new Date(m.createdAt.getTime() + SAME_TEXT_WINDOW_MS) },
      },
      select: { id: true },
    });
    if (sameText) continue;

    const match = await matchContact(prisma, contactPhone);
    const created = await prisma.whatsAppMessage.createMany({
      data: {
        ...match,
        direction: "OUTBOUND",
        source: "STAFF",
        contactPhone,
        waChatId: contactPhone !== m.contactPhone ? m.contactPhone : null,
        body: m.body.slice(0, 4096),
        externalId: `wae-${m.externalId}`,
        status: (m.status ?? "sent").slice(0, 30),
        errorMessage: m.errorMessage?.slice(0, 1000) ?? null,
        createdAt: m.createdAt,
        mediaMime: m.media?.mime ?? null,
        mediaFilename: m.media?.filename ?? null,
        mediaSize: m.media?.size ?? null,
        // Our own messages are not "unread".
        readAt: m.createdAt,
      },
      skipDuplicates: true,
    });
    if (created.count === 0) continue;
    imported += created.count;

    // Staff answered outside the app: an AI draft written before that reply is moot.
    await prisma.waAgentRun.updateMany({
      where: { contactPhone, status: { in: ["PENDING_APPROVAL", "ESCALATED"] }, triggerAt: { lt: m.createdAt } },
      data: { status: "SUPERSEDED", decidedAt: new Date() },
    });
  }
  return imported;
}

/**
 * WA Engine answers a send with "queued" and decides sent / failed seconds later.
 * Reads the newest outgoing messages and copies their final status onto our rows.
 * A notification whose send failed goes back to the outbox for a retry (with
 * backoff), or is marked FAILED when retrying cannot help or attempts are used up.
 */
export async function syncOutboundStatuses(opts: { limit?: number } = {}) {
  const messages = await listWaEngineMessages({ direction: "outgoing", limit: opts.limit ?? 100 });
  const imported = await importOutboundMessages(messages).catch((error) => {
    console.error("[whatsapp] importing outgoing messages failed", error);
    return 0;
  });
  const byId = new Map(messages.filter((m) => m.status).map((m) => [`wae-${m.externalId}`, m]));
  if (byId.size === 0) return { imported, checked: 0, updated: 0, requeued: 0, failed: 0 };

  // Only rows whose status may still change.
  const rows = await prisma.whatsAppMessage.findMany({
    where: { externalId: { in: [...byId.keys()] }, direction: "OUTBOUND", status: { notIn: ["sent", "failed", "delivered", "read"] } },
    select: { id: true, externalId: true, status: true, notificationJobId: true },
  });

  const summary = { imported, checked: rows.length, updated: 0, requeued: 0, failed: 0 };
  for (const row of rows) {
    const msg = byId.get(row.externalId!)!;
    if (msg.status === row.status) continue;

    await prisma.whatsAppMessage.update({
      where: { id: row.id },
      data: { status: msg.status!.slice(0, 30), errorMessage: msg.errorMessage?.slice(0, 1000) ?? null },
    });
    summary.updated += 1;

    if (msg.status === "failed" && row.notificationJobId) {
      const outcome = await failNotificationJob(row.notificationJobId, msg.errorMessage ?? "WA Engine send failed");
      if (outcome) summary[outcome] += 1;
    }
  }
  return summary;
}

async function failNotificationJob(jobId: string, error: string): Promise<"requeued" | "failed" | null> {
  const job = await prisma.notificationJob.findUnique({
    where: { id: jobId },
    select: { status: true, attempts: true, maxAttempts: true },
  });
  if (!job || job.status !== "SENT") return null; // already handled

  const message = `WA Engine: ${error}`.slice(0, 1000);
  if (isPermanentSendError(error) || job.attempts >= job.maxAttempts) {
    console.error(`[notifications] job ${jobId} failed at WA Engine: ${error}`);
    await prisma.notificationJob.update({ where: { id: jobId }, data: { status: "FAILED", lastError: message } });
    return "failed";
  }
  // Same backoff as the dispatcher: 2, 4, 8 … minutes, capped at 1 hour.
  const delayMinutes = Math.min(2 ** job.attempts, 60);
  await prisma.notificationJob.update({
    where: { id: jobId },
    data: {
      status: "QUEUED",
      scheduledAt: new Date(Date.now() + delayMinutes * 60_000),
      lastError: message,
      sentAt: null,
      providerMessageId: null,
    },
  });
  return "requeued";
}

/** Inbound replies + outbound delivery status, for the cron. */
export async function syncWhatsApp() {
  const inbound = await syncInboundWhatsApp({ limit: 100 });
  const linked = await autoLinkChats().catch((error) => {
    console.error("[whatsapp] auto-link failed", error);
    return 0;
  });
  const outbound = await syncOutboundStatuses({ limit: 100 });
  return { inbound, linked, outbound };
}

/**
 * Logs an outbox notification just handed to the WhatsApp provider (service connection).
 * One row per job: a retry after a failed send updates the row instead of adding one.
 */
export async function recordNotificationMessage(input: {
  jobId: string;
  branchId: string | null;
  phone: string;
  body: string;
  providerMessageId: string;
  status: string;
}) {
  const match = await matchContact(prisma, input.phone);
  const status = input.status.slice(0, 30);
  await prisma.whatsAppMessage.upsert({
    where: { notificationJobId: input.jobId },
    create: {
      ...match,
      branchId: input.branchId ?? match.branchId,
      direction: "OUTBOUND",
      source: "NOTIFICATION",
      contactPhone: input.phone,
      body: input.body.slice(0, 4096),
      externalId: input.providerMessageId,
      status,
      notificationJobId: input.jobId,
    },
    update: { externalId: input.providerMessageId, status, errorMessage: null, createdAt: new Date() },
  });
}

export interface ConversationRow {
  contactPhone: string;
  contactName: string | null;
  branchId: string | null;
  guardianId: string | null;
  guardianName: string | null;
  studentId: string | null;
  studentName: string | null;
  leadId: string | null;
  leadName: string | null;
  lastBody: string;
  lastMediaMime: string | null;
  lastMediaFilename: string | null;
  lastDirection: "INBOUND" | "OUTBOUND";
  lastStatus: string | null;
  lastAt: Date;
  unread: number;
  /** An open AI draft for this chat. */
  agentState: "PENDING_APPROVAL" | "ESCALATED" | null;
}

/** One row per contact, newest first. Run inside withRLS: policies decide what is visible. */
export async function listConversations(tx: Db, opts: { q?: string; limit?: number } = {}): Promise<ConversationRow[]> {
  const q = opts.q?.trim();
  const like = q ? `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%` : null;

  return tx.$queryRaw<ConversationRow[]>`
    with latest as (
      select distinct on (m.contact_phone)
             m.contact_phone, m.body, m.media_mime, m.media_filename, m.direction::text as direction, m.status, m.created_at, m.branch_id
        from whatsapp_messages m
       order by m.contact_phone, m.created_at desc
    ),
    who as (
      select distinct on (m.contact_phone)
             m.contact_phone, m.contact_name, m.guardian_id, m.student_id, m.lead_id
        from whatsapp_messages m
       order by m.contact_phone,
                (m.guardian_id is not null or m.student_id is not null or m.lead_id is not null) desc,
                (m.contact_name is not null) desc,
                m.created_at desc
    ),
    unread as (
      select contact_phone, count(*)::int as n
        from whatsapp_messages
       where direction = 'INBOUND' and read_at is null
       group by contact_phone
    )
    select l.contact_phone as "contactPhone", w.contact_name as "contactName", l.branch_id as "branchId",
           w.guardian_id as "guardianId", g.full_name as "guardianName",
           w.student_id as "studentId", s.full_name as "studentName",
           w.lead_id as "leadId", ld.parent_name as "leadName",
           l.body as "lastBody", l.media_mime as "lastMediaMime", l.media_filename as "lastMediaFilename", l.direction as "lastDirection", l.status as "lastStatus", l.created_at as "lastAt",
           coalesce(u.n, 0) as unread,
           (select r.status::text from wa_agent_runs r
             where r.contact_phone = l.contact_phone and r.status in ('PENDING_APPROVAL', 'ESCALATED')
             order by r.created_at desc limit 1) as "agentState"
      from latest l
      join who w on w.contact_phone = l.contact_phone
      left join unread u on u.contact_phone = l.contact_phone
      left join guardians g on g.id = w.guardian_id
      left join students s on s.id = w.student_id
      left join leads ld on ld.id = w.lead_id
     where ${like}::text is null
        or l.contact_phone ilike ${like} or w.contact_name ilike ${like}
        or g.full_name ilike ${like} or s.full_name ilike ${like} or ld.parent_name ilike ${like}
     order by l.created_at desc
     limit ${opts.limit ?? 100}::int`;
}

/** Messages with one contact, oldest first (the last `limit`). */
export async function getThread(tx: Db, phone: string, limit = 200) {
  const rows = await tx.whatsAppMessage.findMany({
    where: { contactPhone: phone },
    orderBy: { createdAt: "desc" },
    take: limit,
    select: {
      id: true,
      direction: true,
      source: true,
      body: true,
      status: true,
      errorMessage: true,
      contactName: true,
      readAt: true,
      createdAt: true,
      waChatId: true,
      mediaMime: true,
      mediaFilename: true,
      mediaSize: true,
      sentBy: { select: { fullName: true } },
    },
  });
  return rows.reverse();
}

/** The open AI draft of a chat, if any (run inside withRLS). */
export async function getOpenAgentDraft(tx: Db, phone: string) {
  const run = await tx.waAgentRun.findFirst({
    where: { contactPhone: phone, status: { in: ["PENDING_APPROVAL", "ESCALATED"] } },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      status: true,
      role: true,
      draftBody: true,
      supervisorReason: true,
      riskLevel: true,
      error: true,
      pendingActions: true,
      createdAt: true,
    },
  });
  if (!run) return null;
  const actions = Array.isArray(run.pendingActions) ? (run.pendingActions as { label?: unknown }[]) : [];
  return {
    ...run,
    status: run.status as "PENDING_APPROVAL" | "ESCALATED",
    createdAt: run.createdAt.toISOString(),
    pendingActions: actions.map((a) => ({ label: String(a.label ?? "") })),
  };
}

export async function markConversationRead(tx: Db, phone: string): Promise<number> {
  const res = await tx.whatsAppMessage.updateMany({
    where: { contactPhone: phone, direction: "INBOUND", readAt: null },
    data: { readAt: new Date() },
  });
  return res.count;
}

/** Total unread inbound messages the caller can see (nav badge). */
export async function countUnread(tx: Db): Promise<number> {
  return tx.whatsAppMessage.count({ where: { direction: "INBOUND", readAt: null } });
}
