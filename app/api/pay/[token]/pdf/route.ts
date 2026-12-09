import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { env } from "@/lib/env";
import { buildInvoicePdf, pdfResponse } from "@/lib/pdf/invoice-pdf";
import { loadInvoiceDocument } from "@/lib/services/billing/invoice.service";
import { enforceRateLimit } from "@/lib/utils/rate-limit";
import { getClientIp } from "@/lib/utils/request";

export const dynamic = "force-dynamic";

/** Public invoice/receipt PDF; the 256-bit token in the WhatsApp link is the credential. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!/^[a-f0-9]{64}$/.test(token)) return NextResponse.json({ error: "Not found" }, { status: 404 });

  try {
    await enforceRateLimit(`invoice-pdf:ip:${await getClientIp()}`, 30, 600);
  } catch {
    return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  }

  const doc = await loadInvoiceDocument(prisma, { publicToken: token });
  if (!doc || doc.status === "DRAFT") return NextResponse.json({ error: "Not found" }, { status: 404 });

  const buffer = buildInvoicePdf(doc, `${env.APP_URL}/pay/${token}`);
  return pdfResponse(buffer, doc.number, request.nextUrl.searchParams.has("download"));
}
