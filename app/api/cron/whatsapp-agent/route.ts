import { NextResponse } from "next/server";
import { runWhatsAppAgent } from "@/lib/services/whatsapp/agent/runner";
import { isAuthorizedCron } from "@/lib/utils/cron-auth";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * AI agent: drafts replies for new WhatsApp messages (Supervisor + specialists).
 * Does nothing unless enabled in WA Agent → WhatsApp AI and ANTHROPIC_API_KEY is set.
 * Drafts wait for staff approval unless Autopilot is on and the Supervisor marks them safe.
 */
export async function GET(request: Request) {
  if (!isAuthorizedCron(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    return NextResponse.json(await runWhatsAppAgent());
  } catch (error) {
    console.error("[whatsapp-agent]", error);
    return NextResponse.json({ error: (error as Error).message }, { status: 500 });
  }
}
