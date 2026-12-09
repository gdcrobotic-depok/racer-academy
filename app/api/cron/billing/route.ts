import { NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { generateDueInvoices, markOverdueInvoices } from "@/lib/services/billing/recurring-billing.service";
import { billableContractIds, generateContractInvoices } from "@/lib/services/schools/school-billing.service";
import { isAuthorizedCron } from "@/lib/utils/cron-auth";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Daily 06:00 WIB: mark overdue first (so new reminders read the right state), then issue
 * due parent invoices and due school-programme invoices (one transaction per contract).
 */
export async function GET(request: Request) {
  if (!isAuthorizedCron(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const overdue = await markOverdueInvoices();
  const generated = await generateDueInvoices();

  const schools = { contracts: 0, invoices: 0, failed: [] as string[] };
  for (const contractId of await billableContractIds(prisma, {})) {
    try {
      const r = await prisma.$transaction((tx) => generateContractInvoices(tx, { contractId, actorId: null }), { timeout: 30_000 });
      schools.contracts += 1;
      schools.invoices += r.created.length;
    } catch (error) {
      console.error("[cron] school billing failed", contractId, error);
      schools.failed.push(contractId);
    }
  }
  return NextResponse.json({ overdue, ...generated, schools });
}
