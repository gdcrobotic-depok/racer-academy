import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { env } from "@/lib/env";

/** One Anthropic client for the WhatsApp agent and the knowledge base. */

export const DEFAULT_AGENT_MODEL = "claude-opus-5-5";

let client: Anthropic | null = null;
export function claude(): Anthropic {
  if (!env.ANTHROPIC_API_KEY) throw new Error("ANTHROPIC_API_KEY is not set");
  client ??= new Anthropic({ apiKey: env.ANTHROPIC_API_KEY });
  return client;
}

export const agentModel = () => env.WA_AGENT_MODEL ?? DEFAULT_AGENT_MODEL;

export interface Usage {
  input: number;
  output: number;
}
export const addUsage = (u: Usage, m: { usage?: { input_tokens?: number | null; output_tokens?: number | null } | null }) => {
  u.input += m.usage?.input_tokens ?? 0;
  u.output += m.usage?.output_tokens ?? 0;
};

export function textOf(message: { content: Array<{ type: string }> }): string {
  return message.content
    .filter((b): b is { type: "text"; text: string } => b.type === "text")
    .map((b) => b.text)
    .join("\n")
    .trim();
}

/** One structured-output (JSON schema) call. */
export async function structured<T>(opts: {
  system: string;
  user: string;
  schema: Record<string, unknown>;
  effort: "low" | "medium" | "high";
  usage: Usage;
  maxTokens?: number;
}): Promise<T> {
  const res = await claude().messages.create({
    model: agentModel(),
    max_tokens: opts.maxTokens ?? 4000,
    system: opts.system,
    messages: [{ role: "user", content: opts.user }],
    output_config: { effort: opts.effort, format: { type: "json_schema", schema: opts.schema } },
  });
  addUsage(opts.usage, res);
  if (res.stop_reason === "refusal") throw new Error("Model declined this request");
  if (res.stop_reason === "max_tokens") throw new Error("Model output was cut off (max_tokens)");
  return JSON.parse(textOf(res)) as T;
}
