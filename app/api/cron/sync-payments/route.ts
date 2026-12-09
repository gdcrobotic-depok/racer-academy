import { NextResponse } from "next/server";
import { syncPendingPayments } from "@/lib/services/billing/payment.service";
import { isAuthorizedCron } from "@/lib/utils/cron-auth";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** Every 30 min: reconcile pending checkouts with the gateway (covers missed webhooks). */
export async function GET(request: Request) {
  if (!isAuthorizedCron(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return NextResponse.json(await syncPendingPayments());
}
