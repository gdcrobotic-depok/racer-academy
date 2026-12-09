import { NextResponse } from "next/server";
import { runNightlyKnowledgeSync } from "@/lib/services/knowledge/sync.service";
import { isAuthorizedCron } from "@/lib/utils/cron-auth";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Nightly knowledge-base refresh: Racer Academy data and racerrobotic.id (switch
 * "Nightly sync"), and new WhatsApp chats → draft Q&A (switch "Mine WhatsApp nightly").
 */
export async function GET(request: Request) {
  if (!isAuthorizedCron(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    return NextResponse.json(await runNightlyKnowledgeSync());
  } catch (error) {
    console.error("[knowledge-sync]", error);
    return NextResponse.json({ error: (error as Error).message }, { status: 500 });
  }
}
