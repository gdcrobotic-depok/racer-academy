import { NextResponse } from "next/server";
import { scheduleLedgerSync } from "@/lib/services/accounting/ledger-sync.service";
import { processGatewayNotification } from "@/lib/services/billing/payment.service";

export const dynamic = "force-dynamic";

/** Xendit invoice callback. Configure in Xendit → Settings → Webhooks → Invoices paid; verified via x-callback-token. */
export async function POST(request: Request) {
  const rawBody = await request.text();
  if (rawBody.length > 64 * 1024) return NextResponse.json({ error: "Too large" }, { status: 413 });

  const result = await processGatewayNotification("XENDIT", request.headers, rawBody);
  if (result.status === 200) scheduleLedgerSync();
  return NextResponse.json(result.body, { status: result.status });
}
