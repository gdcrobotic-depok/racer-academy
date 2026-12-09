import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import type { BetaMessage } from "@anthropic-ai/sdk/resources/beta/messages/messages";
import { prisma } from "@/lib/db/prisma";
import { env } from "@/lib/env";
import type { Prisma } from "@/lib/generated/prisma/client";
import { matchContact } from "../inbox.service";
import { formatContactId } from "../wa-engine-protocol";
import {
  AGENT_ROLES,
  cleanDraft,
  decideOutcome,
  REVIEW_SCHEMA,
  RISK_LEVELS,
  SUPERVISOR_DECISIONS,
  TRIAGE_SCHEMA,
  type Review,
  type Triage,
} from "./policy";
import { reviewSystemPrompt, specialistSystemPrompt, TRIAGE_SYSTEM } from "./prompts";
import { describeMessage } from "../media";
import { sendAgentRun } from "./send";
import { buildAgentTools, WEBSITE_FETCH_TOOL, type AgentToolContext } from "./tools";

/**
 * The WhatsApp agent team, run by the cron for each chat with a new message:
 *
 *   Supervisor (triage) ─▶ specialist (sales / admin / cs / crm, with tools)
 *                       ─▶ Supervisor (review) ─▶ decideOutcome() ─▶ send or queue
 *
 * Every run is stored in wa_agent_runs with the draft, the Supervisor's verdict and
 * what the tools did, so staff can see why a reply was (or was not) sent.
 */

export const DEFAULT_AGENT_MODEL = "claude-opus-5-5";
const DEBOUNCE_SECONDS = 45; // let the parent finish typing a burst of messages
const LOOKBACK_HOURS = 1; // older unanswered chats are left to staff (staff phone replies are invisible to us)
const CHATS_PER_TICK = 3;
const TRANSCRIPT_MESSAGES = 30;

let client: Anthropic | null = null;
function claude() {
  if (!env.ANTHROPIC_API_KEY) throw new Error("ANTHROPIC_API_KEY is not set");
  client ??= new Anthropic({ apiKey: env.ANTHROPIC_API_KEY });
  return client;
}
const model = () => env.WA_AGENT_MODEL ?? DEFAULT_AGENT_MODEL;

interface Usage {
  input: number;
  output: number;
}
const addUsage = (u: Usage, m: { usage?: { input_tokens?: number | null; output_tokens?: number | null } | null }) => {
  u.input += m.usage?.input_tokens ?? 0;
  u.output += m.usage?.output_tokens ?? 0;
};

const TZ = "Asia/Jakarta";
const stamp = (d: Date) =>
  new Intl.DateTimeFormat("id-ID", { timeZone: TZ, dateStyle: "medium", timeStyle: "short" }).format(d);

async function buildTranscript(contactPhone: string) {
  const rows = await prisma.whatsAppMessage.findMany({
    where: { contactPhone },
    orderBy: { createdAt: "desc" },
    take: TRANSCRIPT_MESSAGES,
    select: {
      direction: true,
      source: true,
      body: true,
      mediaMime: true,
      mediaFilename: true,
      createdAt: true,
      contactName: true,
      sentBy: { select: { fullName: true } },
    },
  });
  rows.reverse();
  const contactName = rows.findLast((r) => r.contactName)?.contactName ?? null;
  const lines = rows.map((r) => {
    const who =
      r.direction === "INBOUND"
        ? "CONTACT"
        : r.source === "NOTIFICATION"
          ? "RACER (automatic notification)"
          : r.source === "AGENT"
            ? "RACER (AI assistant)"
            : `RACER (staff${r.sentBy?.fullName ? ` ${r.sentBy.fullName}` : ""})`;
    const text = describeMessage(r.body, { mime: r.mediaMime, filename: r.mediaFilename });
    return `[${stamp(r.createdAt)}] ${who}: ${text || "[media / non-text message]"}`;
  });
  return { contactName, text: lines.join("\n") };
}

function textOf(message: { content: Array<{ type: string }> }) {
  return message.content
    .filter((b): b is { type: "text"; text: string } => b.type === "text")
    .map((b) => b.text)
    .join("\n")
    .trim();
}

/** One structured-output call (Supervisor steps). */
async function structured<T>(opts: {
  system: string;
  user: string;
  schema: Record<string, unknown>;
  effort: "low" | "medium";
  usage: Usage;
}): Promise<T> {
  const res = await claude().messages.create({
    model: model(),
    max_tokens: 4000,
    system: opts.system,
    messages: [{ role: "user", content: opts.user }],
    output_config: { effort: opts.effort, format: { type: "json_schema", schema: opts.schema } },
  });
  addUsage(opts.usage, res);
  if (res.stop_reason === "refusal") throw new Error("Model declined this request");
  return JSON.parse(textOf(res)) as T;
}

function isTransient(error: unknown) {
  if (error instanceof Anthropic.APIError) return error.status === undefined || error.status === 429 || error.status >= 500;
  return false;
}

export interface AgentRunResult {
  contactPhone: string;
  status: string;
  why?: string;
  error?: string;
}

/** Drafts (and maybe sends) a reply for one chat whose newest inbound message is `triggerAt`. */
export async function runAgentForChat(contactPhone: string, triggerAt: Date, autopilot: boolean, extra: string | null): Promise<AgentRunResult> {
  const usage: Usage = { input: 0, output: 0 };
  const ctx: AgentToolContext = {
    contactId: contactPhone,
    match: await matchContact(prisma, contactPhone),
    log: [],
    pendingActions: [],
    escalation: null,
  };
  let triage: Triage | null = null;
  let draft: string | null = null;
  let review: Review | null = null;

  try {
    const { contactName, text } = await buildTranscript(contactPhone);
    const header = `Now: ${stamp(new Date())} (Asia/Jakarta)\nWhatsApp contact: ${contactName ?? "(no name)"} · ${formatContactId(contactPhone)}`;
    const chat = `<chat>\n${text}\n</chat>`;

    // 1. Supervisor: route.
    triage = await structured<Triage>({ system: TRIAGE_SYSTEM, user: `${header}\n\n${chat}`, schema: TRIAGE_SCHEMA, effort: "low", usage });
    if (!AGENT_ROLES.includes(triage.role)) triage.role = "cs";

    if (triage.needs_reply) {
      // 2. Specialist: research with tools, draft the reply.
      const runner = claude().beta.messages.toolRunner({
        model: model(),
        max_tokens: 16000,
        max_iterations: 10,
        system: specialistSystemPrompt(triage.role, extra),
        tools: [...buildAgentTools(ctx), WEBSITE_FETCH_TOOL],
        output_config: { effort: "medium" },
        messages: [
          {
            role: "user",
            content: `${header}\nSupervisor routing: ${triage.role} · intent: ${triage.intent}\n\n${chat}\n\nReply to the contact's latest message(s).`,
          },
        ],
      });
      let final: BetaMessage | undefined;
      for await (const message of runner) {
        addUsage(usage, message);
        final = message;
      }
      if (!final || final.stop_reason === "refusal") throw new Error("Specialist produced no reply");
      draft = cleanDraft(textOf(final));
      if (final.stop_reason === "max_tokens" || final.stop_reason === "pause_turn") {
        ctx.log.push({ tool: "runner", input: {}, result: `Stopped early (${final.stop_reason}).`, at: new Date().toISOString() });
      }

      // 3. Supervisor: review.
      if (draft && draft !== "NO_REPLY") {
        const toolSummary = ctx.log.map((l) => `- ${l.tool}(${JSON.stringify(l.input)}) → ${l.result.slice(0, 600)}`).join("\n") || "(no tools used)";
        review = await structured<Review>({
          system: reviewSystemPrompt(extra),
          user: [
            header,
            chat,
            `Specialist role: ${triage.role}`,
            `Tool results the specialist saw:\n${toolSummary}`,
            ctx.pendingActions.length ? `Actions that run if the reply is sent:\n${ctx.pendingActions.map((a) => `- book trial: ${a.label}`).join("\n")}` : "",
            ctx.escalation ? `The specialist escalated: ${ctx.escalation.reason} (${ctx.escalation.urgency})` : "",
            `<draft_reply>\n${draft}\n</draft_reply>`,
          ]
            .filter(Boolean)
            .join("\n\n"),
          schema: REVIEW_SCHEMA,
          effort: "medium",
          usage,
        });
        if (!SUPERVISOR_DECISIONS.includes(review.decision) || !RISK_LEVELS.includes(review.risk)) review = null;
      }
    }
  } catch (error) {
    if (isTransient(error)) {
      console.warn(`[wa-agent] ${contactPhone}: transient error, will retry`, (error as Error).message);
      return { contactPhone, status: "RETRY", error: (error as Error).message };
    }
    console.error(`[wa-agent] ${contactPhone}`, error);
    await prisma.waAgentRun.create({
      data: {
        contactPhone,
        branchId: ctx.match.branchId,
        triggerAt,
        role: triage?.role ?? null,
        status: "FAILED",
        triage: (triage ?? undefined) as unknown as Prisma.InputJsonValue | undefined,
        draftBody: draft,
        error: (error as Error).message.slice(0, 1000),
        actionLog: ctx.log as unknown as Prisma.InputJsonValue,
        inputTokens: usage.input,
        outputTokens: usage.output,
      },
    });
    return { contactPhone, status: "FAILED", error: (error as Error).message };
  }

  const { outcome, why } = decideOutcome({
    autopilot,
    draft: triage?.needs_reply ? draft : null,
    review,
    escalated: ctx.escalation !== null,
    pendingActionCount: ctx.pendingActions.length,
  });

  const run = await prisma.$transaction(async (tx) => {
    // Only the newest draft of a chat stays open.
    await tx.waAgentRun.updateMany({ where: { contactPhone, status: "PENDING_APPROVAL" }, data: { status: "SUPERSEDED" } });
    if (outcome === "ESCALATED") {
      await tx.waAgentRun.updateMany({ where: { contactPhone, status: "ESCALATED" }, data: { status: "SUPERSEDED" } });
    }
    return tx.waAgentRun.create({
      data: {
        contactPhone,
        branchId: ctx.match.branchId,
        triggerAt,
        role: triage?.role ?? null,
        status: outcome === "AUTO_SEND" ? "PENDING_APPROVAL" : outcome,
        triage: (triage ?? undefined) as unknown as Prisma.InputJsonValue | undefined,
        draftBody: draft &&draft !== "NO_REPLY" ? draft : null,
        supervisorDecision: review?.decision ?? (ctx.escalation ? "escalate" : null),
        supervisorReason: [review?.reason, ctx.escalation ? `Escalated: ${ctx.escalation.reason}` : null, why].filter(Boolean).join(" · ").slice(0, 2000),
        riskLevel: review?.risk ?? null,
        pendingActions: ctx.pendingActions as unknown as Prisma.InputJsonValue,
        actionLog: ctx.log as unknown as Prisma.InputJsonValue,
        inputTokens: usage.input,
        outputTokens: usage.output,
      },
      select: { id: true },
    });
  });

  if (outcome !== "AUTO_SEND") return { contactPhone, status: outcome, why };

  // Autopilot: only if nothing changed while the agents worked.
  const newer = await prisma.whatsAppMessage.findFirst({
    where: {
      contactPhone,
      createdAt: { gt: triggerAt },
      OR: [{ direction: "INBOUND" }, { direction: "OUTBOUND", source: { in: ["STAFF", "AGENT"] } }],
    },
    select: { id: true },
  });
  if (newer) return { contactPhone, status: "PENDING_APPROVAL", why: "Chat moved on while drafting; kept for approval." };

  try {
    await sendAgentRun(run.id, { actorId: null, auto: true });
    return { contactPhone, status: "AUTO_SENT", why };
  } catch (error) {
    return { contactPhone, status: "FAILED", error: (error as Error).message };
  }
}

interface DueChat {
  contactPhone: string;
  triggerAt: Date;
}

/** Chats whose newest message is from the contact, unanswered, and not yet handled by a run. */
async function findDueChats(limit: number): Promise<DueChat[]> {
  return prisma.$queryRaw<DueChat[]>`
    with last_in as (
      select distinct on (contact_phone) contact_phone, created_at
        from whatsapp_messages
       where direction = 'INBOUND' and created_at > now() - make_interval(hours => ${LOOKBACK_HOURS}::int)
       order by contact_phone, created_at desc
    )
    select li.contact_phone as "contactPhone", li.created_at as "triggerAt"
      from last_in li
     where li.created_at < now() - make_interval(secs => ${DEBOUNCE_SECONDS}::int)
       and not exists (
             select 1 from whatsapp_messages o
              where o.contact_phone = li.contact_phone and o.direction = 'OUTBOUND'
                and o.source in ('STAFF', 'AGENT') and o.created_at > li.created_at)
       and not exists (
             select 1 from wa_agent_runs r
              where r.contact_phone = li.contact_phone and r.trigger_at >= li.created_at)
     order by li.created_at asc
     limit ${limit}::int`;
}

// One VM, one Node process (PM2): an in-process flag keeps overlapping cron ticks
// from drafting the same chat twice.
let running = false;

export async function runWhatsAppAgent(): Promise<{ skipped?: string; runs?: AgentRunResult[] }> {
  if (!env.ANTHROPIC_API_KEY) return { skipped: "ANTHROPIC_API_KEY not set" };
  const settings = await prisma.waAgentSettings.findUnique({ where: { id: 1 } });
  if (!settings?.enabled) return { skipped: "agent disabled" };
  if (running) return { skipped: "previous run still busy" };

  running = true;
  try {
    const due = await findDueChats(CHATS_PER_TICK);
    const runs: AgentRunResult[] = [];
    for (const chat of due) {
      runs.push(await runAgentForChat(chat.contactPhone, chat.triggerAt, settings.autopilot, settings.extraInstructions));
    }
    return { runs };
  } finally {
    running = false;
  }
}
