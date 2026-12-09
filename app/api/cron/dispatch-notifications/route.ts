import { NextResponse } from "next/server";
import { dispatchDueNotifications } from "@/lib/services/notifications/dispatcher";
import { isAuthorizedCron } from "@/lib/utils/cron-auth";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: Request) {
  if (!isAuthorizedCron(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const summary = await dispatchDueNotifications({ batchSize: 50 });
  return NextResponse.json(summary);
}
