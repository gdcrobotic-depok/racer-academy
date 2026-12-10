import Link from "next/link";
import { redirect } from "next/navigation";
import { Bot, MessageCircle, Search, UserRound } from "lucide-react";
import { requirePagePermission } from "@/lib/auth/guards";
import { hasPermission } from "@/lib/auth/permissions";
import { withRLS } from "@/lib/db/with-rls";
import { env } from "@/lib/env";
import { getOpenAgentDraft, getThread, listConversations, matchContact } from "@/lib/services/whatsapp/inbox.service";
import { AgentDraftCard } from "@/components/inbox/agent-draft-card";
import { cn } from "@/lib/utils/cn";
import { formatDateTime, formatShortDate, formatTime } from "@/lib/utils/dates";
import { resolveChatIds, suggestLinks } from "@/lib/services/whatsapp/contact-link.service";
import { describeMessage, isMediaPlaceholder, mediaKind } from "@/lib/services/whatsapp/media";
import { formatContactId, isLidContact } from "@/lib/services/whatsapp/wa-engine-protocol";
import { inboxQuerySchema } from "@/lib/validations/inbox";
import { ChatLinkBar, ChatUnlinkButton } from "@/components/inbox/chat-link";
import { InboxLive } from "@/components/inbox/inbox-live";
import { MessageMedia } from "@/components/inbox/message-media";
import { InboxReplyForm } from "@/components/inbox/inbox-reply-form";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

export const metadata = { title: "WA Agent" };

const TZ = "Asia/Jakarta";

const STATUS_LABEL: Record<string, string> = {
  queued: "⏳ antre",
  sending: "⏳ mengirim",
  sent: "✓ terkirim",
  delivered: "✓✓ diterima",
  read: "✓✓ dibaca",
  failed: "✕ gagal",
  logged: "log only",
};

function sameDay(a: Date, b: Date) {
  return formatShortDate(a, TZ) === formatShortDate(b, TZ);
}

export default async function InboxPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requirePagePermission("inbox:access");
  const query = inboxQuerySchema.parse(await searchParams);

  // Old links to a hidden-number chat lead to the customer's merged chat.
  if (query.phone && isLidContact(query.phone)) {
    const merged = (await resolveChatIds([query.phone])).get(query.phone)!;
    if (merged !== query.phone) redirect(`/inbox?${new URLSearchParams({ phone: merged })}`);
  }

  const { conversations, thread, contact, draft, suggestions } = await withRLS(user, async (tx) => {
    const conversations = await listConversations(tx, { q: query.q });
    if (!query.phone) return { conversations, thread: [], contact: null, draft: null, suggestions: [] };

    const [thread, draft] = await Promise.all([getThread(tx, query.phone), getOpenAgentDraft(tx, query.phone)]);
    // Name / links for the header: from the conversation row, else look the number up.
    const row = conversations.find((c) => c.contactPhone === query.phone);
    const match = row ? null : await matchContact(tx, query.phone);
    const [guardian, student, lead] = await Promise.all([
      match?.guardianId ? tx.guardian.findUnique({ where: { id: match.guardianId }, select: { fullName: true } }) : null,
      match?.studentId ? tx.student.findUnique({ where: { id: match.studentId }, select: { fullName: true } }) : null,
      match?.leadId ? tx.lead.findUnique({ where: { id: match.leadId }, select: { parentName: true } }) : null,
    ]);
    const contact = row ?? {
      contactPhone: query.phone,
      contactName: null,
      guardianId: guardian ? match!.guardianId : null,
      guardianName: guardian?.fullName ?? null,
      studentId: student ? match!.studentId : null,
      studentName: student?.fullName ?? null,
      leadId: lead ? match!.leadId : null,
      leadName: lead?.parentName ?? null,
      unread: 0,
    };
    const suggestions = isLidContact(query.phone)
      ? await suggestLinks(tx, query.phone, [contact.contactName, ...thread.map((m) => m.contactName)])
      : [];
    return { conversations, thread, contact, draft, suggestions };
  });
  const hasTabs = hasPermission(user.roles, "settings:manage");

  const now = new Date();
  const totalUnread = conversations.reduce((n, c) => n + c.unread, 0);
  const providerNote =
    env.NOTIFICATION_DRIVER === "log"
      ? "Log mode: messages are printed to the server log, not sent."
      : env.WHATSAPP_PROVIDER === "waengine"
        ? "Sent via WA Engine."
        : "Sent via WhatsApp Cloud API (replies only within 24 h of the parent's last message).";

  const displayName = (c: { guardianName: string | null; studentName: string | null; leadName: string | null; contactName: string | null; contactPhone: string }) =>
    c.guardianName ?? c.studentName ?? c.leadName ?? c.contactName ?? formatContactId(c.contactPhone);

  return (
    <>
      <PageHeader title="WA Agent" description={`Chat with parents and students · ${totalUnread} unread · ${providerNote}`} />
      <InboxLive phone={query.phone} unread={contact?.unread ?? 0} />

      <Card
        className={cn(
          "grid gap-0 overflow-hidden py-0 md:min-h-[32rem] md:grid-cols-[20rem_1fr]",
          // Super admins also see the WA Agent tabs above the page.
          hasTabs ? "md:h-[calc(100dvh-15.5rem)]" : "md:h-[calc(100dvh-12rem)]",
        )}
      >
        {/* Conversation list */}
        <div className={cn("flex min-h-0 flex-col border-b md:border-r md:border-b-0", query.phone && "hidden md:flex")}>
          <div className="grid gap-2 border-b p-3">
            <form role="search" className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input name="q" defaultValue={query.q} placeholder="Search name or number" className="pl-9" aria-label="Search conversations" />
            </form>
            <form className="flex gap-2">
              <Input name="phone" placeholder="New chat: 0812…" aria-label="Start a chat with a phone number" inputMode="tel" />
              <Button type="submit" variant="secondary">
                Open
              </Button>
            </form>
          </div>
          <ul className="min-h-0 flex-1 overflow-y-auto">
            {conversations.length === 0 ? (
              <li className="p-6 text-center text-sm text-muted-foreground">No conversations yet.</li>
            ) : (
              conversations.map((c) => {
                const active = c.contactPhone === query.phone;
                return (
                  <li key={c.contactPhone}>
                    <Link
                      href={`/inbox?${new URLSearchParams({ phone: c.contactPhone, ...(query.q ? { q: query.q } : {}) })}`}
                      aria-current={active ? "page" : undefined}
                      className={cn("grid gap-0.5 border-b px-3 py-2.5 text-sm hover:bg-muted", active && "bg-accent")}
                    >
                      <span className="flex items-center justify-between gap-2">
                        <span className={cn("truncate", c.unread ? "font-semibold" : "font-medium")}>{displayName(c)}</span>
                        <span className="shrink-0 text-xs text-muted-foreground">
                          {sameDay(c.lastAt, now) ? formatTime(c.lastAt, TZ) : formatShortDate(c.lastAt, TZ)}
                        </span>
                      </span>
                      <span className="flex items-center justify-between gap-2">
                        <span className="truncate text-muted-foreground">
                          {c.lastDirection === "OUTBOUND" && c.lastStatus === "failed" ? (
                            <span className="font-medium text-destructive">✕ Gagal · </span>
                          ) : null}
                          {c.lastDirection === "OUTBOUND" ? "Anda: " : ""}
                          {describeMessage(c.lastBody, { mime: c.lastMediaMime, filename: c.lastMediaFilename }) || "[media]"}
                        </span>
                        <span className="flex shrink-0 items-center gap-1">
                          {c.agentState === "ESCALATED" ? (
                            <Badge variant="destructive">Escalated</Badge>
                          ) : c.agentState === "PENDING_APPROVAL" ? (
                            <Badge variant="info">AI draft</Badge>
                          ) : null}
                          {c.unread ? <Badge className="rounded-full">{c.unread}</Badge> : null}
                        </span>
                      </span>
                      {!c.guardianId && !c.studentId && !c.leadId ? (
                        <span className="text-xs text-warning">Unknown number</span>
                      ) : null}
                    </Link>
                  </li>
                );
              })
            )}
          </ul>
        </div>

        {/* Thread */}
        {contact ? (
          <section className="flex min-h-[28rem] flex-col md:min-h-0" aria-label={`Chat with ${displayName(contact)}`}>
            <header className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
              <div className="min-w-0">
                <Link href="/inbox" className="mb-1 block text-xs text-muted-foreground hover:underline md:hidden">
                  ← All chats
                </Link>
                <h2 className="truncate font-semibold">{displayName(contact)}</h2>
                <p className="text-xs text-muted-foreground">
                  {formatContactId(contact.contactPhone)}
                  {contact.contactName && contact.contactName !== displayName(contact) ? ` · WA: ${contact.contactName}` : ""}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {contact.guardianId ? (
                  <Button asChild size="sm" variant="outline">
                    <Link href={`/parents/${contact.guardianId}`}>Parent profile</Link>
                  </Button>
                ) : null}
                {contact.studentId ? (
                  <Button asChild size="sm" variant="outline">
                    <Link href={`/students/${contact.studentId}`}>Student profile</Link>
                  </Button>
                ) : null}
                {contact.leadId ? (
                  <Button asChild size="sm" variant="outline">
                    <Link href={`/crm/leads/${contact.leadId}`}>Lead</Link>
                  </Button>
                ) : null}
                {thread.some((m) => m.waChatId) ? <ChatUnlinkButton phone={contact.contactPhone} /> : null}
              </div>
            </header>
            {isLidContact(contact.contactPhone) ? (
              <ChatLinkBar key={contact.contactPhone} chatId={contact.contactPhone} suggestions={suggestions} />
            ) : null}

            {/* column-reverse keeps the view pinned to the newest message */}
            <ol className="flex min-h-0 flex-1 flex-col-reverse gap-2 overflow-y-auto bg-muted/30 p-4">
              {thread.length === 0 ? (
                <li className="m-auto flex flex-col items-center gap-2 text-sm text-muted-foreground">
                  <MessageCircle className="size-8" /> No messages yet. Write the first one below.
                </li>
              ) : (
                [...thread].reverse().map((m) => {
                  const out = m.direction === "OUTBOUND";
                  const sticker = m.mediaMime ? mediaKind(m.mediaMime, m.mediaFilename) === "sticker" : false;
                  const caption = m.mediaMime && isMediaPlaceholder(m.body, m.mediaFilename) ? "" : m.body;
                  return (
                    <li key={m.id} className={cn("flex", out ? "justify-end" : "justify-start")}>
                      <div
                        className={cn(
                          "max-w-[85%] rounded-lg px-3 py-2 text-sm sm:max-w-[70%]",
                          sticker ? "px-0 py-0" : out ? "bg-primary text-primary-foreground shadow-xs" : "bg-background shadow-xs",
                        )}
                      >
                        {m.mediaMime ? (
                          <MessageMedia messageId={m.id} mime={m.mediaMime} filename={m.mediaFilename} size={m.mediaSize} outbound={out} />
                        ) : null}
                        {caption ? (
                          <p className="break-words whitespace-pre-wrap">{caption}</p>
                        ) : m.mediaMime ? null : (
                          <em className="opacity-70">[media / non-text message]</em>
                        )}
                        <p className={cn("mt-1 flex items-center gap-1 text-[11px]", out ? "text-primary-foreground/75" : "text-muted-foreground")}>
                          {out ? (
                            m.source === "NOTIFICATION" ? (
                              <>
                                <Bot className="size-3" /> Otomatis ·
                              </>
                            ) : m.source === "AGENT" ? (
                              <>
                                <Bot className="size-3" /> AI{m.sentBy ? ` · disetujui ${m.sentBy.fullName}` : " · autopilot"} ·
                              </>
                            ) : (
                              <>
                                <UserRound className="size-3" /> {m.sentBy?.fullName ?? "Staff (di luar app)"} ·
                              </>
                            )
                          ) : null}
                          {formatDateTime(m.createdAt, TZ)}
                          {out ? ` · ${STATUS_LABEL[m.status ?? ""] ?? m.status ?? ""}` : ""}
                        </p>
                        {out && m.status === "failed" ? (
                          <p className="mt-1 rounded bg-destructive/90 px-2 py-1 text-[11px] text-white">
                            Gagal terkirim{m.errorMessage ? `: ${m.errorMessage.slice(0, 200)}` : ""}
                          </p>
                        ) : null}
                      </div>
                    </li>
                  );
                })
              )}
            </ol>

            {draft ? <AgentDraftCard key={draft.id} draft={draft} /> : null}
            <InboxReplyForm phone={contact.contactPhone} />
          </section>
        ) : (
          <div className="hidden flex-col items-center justify-center gap-2 p-8 text-center text-sm text-muted-foreground md:flex">
            <MessageCircle className="size-10" />
            Pick a conversation, or start a new chat with a phone number.
          </div>
        )}
      </Card>
    </>
  );
}
