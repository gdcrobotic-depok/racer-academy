import { NextResponse } from "next/server";
import { env } from "@/lib/env";
import { syncWhatsApp } from "@/lib/services/whatsapp/inbox.service";
import { isAuthorizedCron } from "@/lib/utils/cron-auth";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Pulls replies from parents / students into the Inbox and final send statuses from WA Engine. */
export async function GET(request: Request) {
  if (!isAuthorizedCron(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!env.WA_ENGINE_MCP_URL) {
    return NextResponse.json({ skipped: "WA_ENGINE_MCP_URL not set" });
  }

  try {
    return NextResponse.json(await syncWhatsApp());
  } catch (error) {
    console.error("[sync-whatsapp]", error);
    return NextResponse.json({ error: (error as Error).message }, { status: 502 });
  }
}
