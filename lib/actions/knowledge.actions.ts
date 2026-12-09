"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { requirePermission } from "@/lib/auth/guards";
import { prisma } from "@/lib/db/prisma";
import { withRLS } from "@/lib/db/with-rls";
import { env } from "@/lib/env";
import { askKnowledge } from "@/lib/services/knowledge/ask.service";
import { beginKnowledgeSync, finishKnowledgeSync } from "@/lib/services/knowledge/sync.service";
import { contentHash } from "@/lib/services/knowledge/text";
import { writeAudit } from "@/lib/utils/audit";
import { runAction, type ActionResult } from "@/lib/utils/action-result";
import { Errors } from "@/lib/utils/errors";
import { kbAskSchema, kbEntrySchema, kbIdSchema, kbSettingsSchema, kbStatusSchema, kbSyncSchema } from "@/lib/validations/knowledge";

const PATH = "/inbox/knowledge";

/**
 * Knowledge base (super admin). Entry edits go through RLS; a synced entry that staff
 * edit is marked staffEdited so later syncs leave it alone.
 */
export async function saveKbEntryAction(input: unknown): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const user = await requirePermission("settings:manage");
    const { id, ...data } = kbEntrySchema.parse(input);
    const saved = await withRLS(user, async (tx) => {
      if (!id) {
        return tx.knowledgeEntry.create({ data: { ...data, source: "MANUAL", updatedById: user.id }, select: { id: true } });
      }
      const prev = await tx.knowledgeEntry.findUnique({ where: { id }, select: { id: true, source: true, title: true, content: true } });
      if (!prev) throw Errors.notFound("Knowledge entry");
      const textChanged = prev.title !== data.title || prev.content !== data.content;
      await tx.knowledgeEntry.update({
        where: { id },
        data: {
          ...data,
          updatedById: user.id,
          ...(prev.source !== "MANUAL" ? { staffEdited: true } : {}),
          ...(textChanged ? { contentHash: contentHash(data.title, data.content) } : {}),
        },
      });
      return { id };
    });
    revalidatePath(PATH);
    return saved;
  });
}

export async function setKbStatusAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requirePermission("settings:manage");
    const { id, status } = kbStatusSchema.parse(input);
    await withRLS(user, async (tx) => {
      const prev = await tx.knowledgeEntry.findUnique({ where: { id }, select: { source: true, content: true } });
      if (!prev) throw Errors.notFound("Knowledge entry");
      if (status === "ACTIVE" && !prev.content.trim()) throw Errors.validation("Write the answer before making this entry active.");
      await tx.knowledgeEntry.update({
        where: { id },
        // Reviewing a synced entry is a staff decision the next sync must keep.
        data: { status, updatedById: user.id, ...(prev.source !== "MANUAL" ? { staffEdited: true } : {}) },
      });
    });
    revalidatePath(PATH);
  });
}

/** Gives a synced entry back to its source: the next sync overwrites it again. */
export async function resetKbEntryAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requirePermission("settings:manage");
    const { id } = kbIdSchema.parse(input);
    const res = await withRLS(user, (tx) =>
      tx.knowledgeEntry.updateMany({ where: { id, source: { in: ["DATABASE", "WEBSITE"] } }, data: { staffEdited: false, contentHash: null, updatedById: user.id } }),
    );
    if (res.count === 0) throw Errors.notFound("Synced entry");
    revalidatePath(PATH);
  });
}

/** Manual entries and WhatsApp drafts can be deleted; synced ones are archived instead (they would come back). */
export async function deleteKbEntryAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requirePermission("settings:manage");
    const { id } = kbIdSchema.parse(input);
    const res = await withRLS(user, (tx) => tx.knowledgeEntry.deleteMany({ where: { id, source: { in: ["MANUAL", "WHATSAPP"] } } }));
    if (res.count === 0) throw Errors.notFound("Manual or WhatsApp entry");
    revalidatePath(PATH);
  });
}

/** Starts a sync in the background (WhatsApp mining can take minutes); the page shows its progress. */
export async function startKbSyncAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requirePermission("settings:manage");
    const { source } = kbSyncSchema.parse(input);
    if (source === "WHATSAPP" && !env.ANTHROPIC_API_KEY) throw Errors.validation("ANTHROPIC_API_KEY is not set on the server.");
    const runId = await beginKnowledgeSync(source, user.id);
    after(async () => {
      try {
        await finishKnowledgeSync(runId, source);
      } catch {
        // recorded on the run
      }
    });
    await writeAudit({ actorId: user.id, action: "knowledge.sync", entityType: "kb_sync_runs", entityId: runId, after: { source } });
    revalidatePath(PATH);
  });
}

export async function updateKbSettingsAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requirePermission("settings:manage");
    const data = kbSettingsSchema.parse(input);
    const res = await withRLS(user, (tx) => tx.waAgentSettings.updateMany({ where: { id: 1 }, data }));
    if (res.count === 0) throw Errors.forbidden();
    await writeAudit({ actorId: user.id, action: "knowledge.settings", entityType: "wa_agent_settings", entityId: "1", after: data });
    revalidatePath(PATH);
  });
}

export interface AskResult {
  answer: string | null;
  hits: { title: string; source: string; branchCode: string | null; content: string }[];
}

/** "Try a question": shows what the agent would find and answer. Sends nothing. */
export async function askKnowledgeAction(input: unknown): Promise<ActionResult<AskResult>> {
  return runAction(async () => {
    await requirePermission("settings:manage");
    if (!env.ANTHROPIC_API_KEY) throw Errors.validation("ANTHROPIC_API_KEY is not set on the server.");
    const { question, branchId } = kbAskSchema.parse(input);
    if (branchId && !(await prisma.branch.findUnique({ where: { id: branchId }, select: { id: true } }))) throw Errors.notFound("Branch");
    const { hits, answer } = await askKnowledge(question, branchId);
    return {
      answer,
      hits: hits.map((h) => ({ title: h.title, source: h.source, branchCode: h.branchCode, content: h.content.slice(0, 600) })),
    };
  });
}
