import { NextResponse } from "next/server";
import { postPendingLedger } from "@/lib/services/accounting/ledger-sync.service";
import { isAuthorizedCron } from "@/lib/utils/cron-auth";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Every 15 min: post every billing/expense document not yet in the ledger
 * (the first run backfills history), then recognise term revenue through last month-end.
 */
export async function GET(request: Request) {
  if (!isAuthorizedCron(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return NextResponse.json(await postPendingLedger({ limit: 2000 }));
}
