import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/session";
import { withRLS } from "@/lib/db/with-rls";
import { env } from "@/lib/env";
import { buildInvoicePdf, pdfResponse } from "@/lib/pdf/invoice-pdf";
import { loadInvoiceDocument } from "@/lib/services/billing/invoice.service";

export const dynamic = "force-dynamic";

/** Signed-in staff or family. RLS decides visibility (families never see drafts). */
export async function GET(request: NextRequest, { params }: { params: Promise<{ invoiceId: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { invoiceId } = await params;
  if (!z.uuid().safeParse(invoiceId).success) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const doc = await withRLS(user, (tx) => loadInvoiceDocument(tx, { id: invoiceId }));
  if (!doc) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const buffer = buildInvoicePdf(doc, `${env.APP_URL}/pay/${doc.publicToken}`);
  return pdfResponse(buffer, doc.number, request.nextUrl.searchParams.has("download"));
}
