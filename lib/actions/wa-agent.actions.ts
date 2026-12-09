"use server";

import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/auth/guards";
import { withRLS } from "@/lib/db/with-rls";
import { writeAudit } from "@/lib/utils/audit";
import { runAction, type ActionResult } from "@/lib/utils/action-result";
import { Errors } from "@/lib/utils/errors";
import { agentSettingsSchema, knowledgeDeleteSchema, knowledgeSchema } from "@/lib/validations/inbox";

const PATH = "/inbox/agent";

/** Switches for the WhatsApp AI agent (super admin). Changes are audited. */
export async function updateAgentSettingsAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requirePermission("settings:manage");
    const data = agentSettingsSchema.parse(input);
    const before = await withRLS(user, async (tx) => {
      const prev = await tx.waAgentSettings.findUnique({ where: { id: 1 }, select: { enabled: true, autopilot: true } });
      const res = await tx.waAgentSettings.updateMany({ where: { id: 1 }, data });
      if (res.count === 0) throw Errors.forbidden();
      return prev;
    });
    await writeAudit({
      actorId: user.id,
      action: "wa_agent.settings",
      entityType: "wa_agent_settings",
      entityId: "1",
      before: before ?? undefined,
      after: { enabled: data.enabled, autopilot: data.autopilot },
    });
    revalidatePath(PATH);
  });
}

export async function saveKnowledgeAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requirePermission("settings:manage");
    const { id, ...data } = knowledgeSchema.parse(input);
    await withRLS(user, async (tx) => {
      if (id) {
        const res = await tx.waKnowledge.updateMany({ where: { id }, data });
        if (res.count === 0) throw Errors.notFound("FAQ entry");
      } else {
        await tx.waKnowledge.create({ data, select: { id: true } });
      }
    });
    revalidatePath(PATH);
  });
}

export async function deleteKnowledgeAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requirePermission("settings:manage");
    const { id } = knowledgeDeleteSchema.parse(input);
    const res = await withRLS(user, (tx) => tx.waKnowledge.deleteMany({ where: { id } }));
    if (res.count === 0) throw Errors.notFound("FAQ entry");
    revalidatePath(PATH);
  });
}
