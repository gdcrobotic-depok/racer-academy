import "server-only";
import { prisma } from "@/lib/db/prisma";
import { addUsage, agentModel, claude, textOf, type Usage } from "@/lib/services/ai/claude";
import { formatKnowledgeHits, searchKnowledge, type KnowledgeHit } from "./search.service";

const SYSTEM = `You are RACER Robotic Academy's WhatsApp assistant (robotics & coding classes for children in Indonesia). Answer the question as a short, warm WhatsApp reply in the language of the question (normally Indonesian), signing off as "Tim RACER Robotic".

Use ONLY the knowledge-base entries given. If they do not answer the question, say a staff member will confirm, and do not guess. No markdown headings or tables.`;

/**
 * Staff preview on the Knowledge Base page: which entries a question finds and the
 * reply the agent could write from them. Never sends anything and does not count as use.
 */
export async function askKnowledge(question: string, branchId: string | null): Promise<{ hits: KnowledgeHit[]; answer: string | null; usage: Usage }> {
  const usage: Usage = { input: 0, output: 0 };
  const hits = await searchKnowledge(prisma, question, { branchId, limit: 6 });
  if (hits.length === 0) return { hits, answer: null, usage };

  const res = await claude().messages.create({
    model: agentModel(),
    max_tokens: 2000,
    system: SYSTEM,
    output_config: { effort: "low" },
    messages: [{ role: "user", content: `<knowledge_base>\n${formatKnowledgeHits(hits)}\n</knowledge_base>\n\nQuestion from a parent:\n${question}` }],
  });
  addUsage(usage, res);
  return { hits, answer: res.stop_reason === "refusal" ? null : textOf(res), usage };
}
