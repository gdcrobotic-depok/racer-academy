/**
 * Pure rules for the WhatsApp agent: what the Supervisor may return and how its
 * verdict becomes a run status. No I/O, so it is unit-tested.
 *
 * The Supervisor (an LLM) proposes; these rules have the last word. A reply is only
 * sent without a human when ALL of these hold:
 *   - Autopilot is switched on (off by default),
 *   - the Supervisor said "auto" with risk "low",
 *   - the reply carries no side effect that waits for it (e.g. a trial booking),
 *   - the specialist did not escalate,
 *   - every link in it points at racerrobotic.id.
 */

export const AGENT_ROLES = ["sales", "admin", "cs", "crm"] as const;
export type AgentRole = (typeof AGENT_ROLES)[number];

export const SUPERVISOR_DECISIONS = ["auto", "approval", "escalate", "no_reply"] as const;
export type SupervisorDecision = (typeof SUPERVISOR_DECISIONS)[number];

export const RISK_LEVELS = ["low", "medium", "high"] as const;
export type RiskLevel = (typeof RISK_LEVELS)[number];

export const NO_REPLY_TOKEN = "NO_REPLY";

/** Supervisor step 1: who handles the chat. */
export const TRIAGE_SCHEMA = {
  type: "object",
  properties: {
    role: { type: "string", enum: [...AGENT_ROLES] },
    intent: { type: "string", description: "What the contact wants, in a few words (Indonesian or English)." },
    needs_reply: { type: "boolean", description: "False for messages that need no answer (stickers, 'ok', a closing thanks after the matter is done)." },
  },
  required: ["role", "intent", "needs_reply"],
  additionalProperties: false,
} as const;

export interface Triage {
  role: AgentRole;
  intent: string;
  needs_reply: boolean;
}

/** Supervisor step 2: may the draft go out on its own? */
export const REVIEW_SCHEMA = {
  type: "object",
  properties: {
    decision: { type: "string", enum: [...SUPERVISOR_DECISIONS] },
    risk: { type: "string", enum: [...RISK_LEVELS] },
    reason: { type: "string", description: "One or two sentences for the staff reviewing the draft." },
  },
  required: ["decision", "risk", "reason"],
  additionalProperties: false,
} as const;

export interface Review {
  decision: SupervisorDecision;
  risk: RiskLevel;
  reason: string;
}

export type RunOutcome = "AUTO_SEND" | "PENDING_APPROVAL" | "ESCALATED" | "NO_REPLY";

// http(s)://…, www.…, and bare "domain.tld/path" (bit.ly/x) links.
const URL_RE = /(?:\bhttps?:\/\/|\bwww\.|\b(?=(?:[a-z0-9-]+\.)+[a-z]{2,}\/))[^\s<>()]+/gi;
const ALLOWED_HOST_RE = /^(?:[a-z0-9-]+\.)*racerrobotic\.id$/i;

/** Links in a reply that point anywhere but racerrobotic.id. */
export function foreignLinks(text: string): string[] {
  const out: string[] = [];
  for (const raw of text.match(URL_RE) ?? []) {
    const href = raw.replace(/[.,;:!?)\]]+$/, "");
    try {
      const host = new URL(/^https?:\/\//i.test(href) ? href : `https://${href}`).hostname;
      if (!ALLOWED_HOST_RE.test(host)) out.push(href);
    } catch {
      out.push(href);
    }
  }
  return out;
}

export interface OutcomeInput {
  autopilot: boolean;
  draft: string | null;
  review: Review | null;
  escalated: boolean;
  pendingActionCount: number;
}

/** Turns the agents' output into what happens next, plus why (for the run log). */
export function decideOutcome(input: OutcomeInput): { outcome: RunOutcome; why: string } {
  const draft = input.draft?.trim() ?? "";
  if (input.escalated) {
    return { outcome: "ESCALATED", why: "Specialist escalated to staff." };
  }
  if (!draft || draft === NO_REPLY_TOKEN) {
    return { outcome: "NO_REPLY", why: "No reply needed." };
  }
  const review = input.review;
  if (!review) return { outcome: "PENDING_APPROVAL", why: "Supervisor review missing." };
  if (review.decision === "escalate") return { outcome: "ESCALATED", why: "Supervisor escalated to staff." };
  if (review.decision === "no_reply") return { outcome: "NO_REPLY", why: "Supervisor: no reply needed." };
  if (review.decision === "approval") return { outcome: "PENDING_APPROVAL", why: "Supervisor asked for approval." };

  // decision === "auto": the guards below can still hold it back.
  if (!input.autopilot) return { outcome: "PENDING_APPROVAL", why: "Autopilot is off." };
  if (review.risk !== "low") return { outcome: "PENDING_APPROVAL", why: `Risk is ${review.risk}.` };
  if (input.pendingActionCount > 0) return { outcome: "PENDING_APPROVAL", why: "Reply books a trial; needs approval." };
  if (foreignLinks(draft).length > 0) return { outcome: "PENDING_APPROVAL", why: "Reply links outside racerrobotic.id." };
  if (draft.length > 1500) return { outcome: "PENDING_APPROVAL", why: "Reply is unusually long." };
  return { outcome: "AUTO_SEND", why: "Supervisor approved; autopilot on." };
}

/** Phone numbers in other people's chats, masked before the agent sees them. */
export function redactNumbers(text: string): string {
  return text.replace(/(?:\+?\d[\d\s-]{7,}\d)/g, "[nomor]");
}

/** Keeps the agent's final text: drops wrapping quotes / code fences it sometimes adds. */
export function cleanDraft(text: string): string {
  let t = text.trim();
  t = t.replace(/^```[a-z]*\n?/i, "").replace(/\n?```$/, "").trim();
  if (/^".*"$/s.test(t)) t = t.slice(1, -1).trim();
  return t.slice(0, 4000);
}
