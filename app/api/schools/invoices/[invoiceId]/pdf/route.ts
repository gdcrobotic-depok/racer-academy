import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { hasPermission } from "@/lib/auth/permissions";
import { getCurrentUser } from "@/lib/auth/session";
import { withRLS } from "@/lib/db/with-rls";
import { pdfResponse } from "@/lib/pdf/invoice-pdf";
import { buildSchoolInvoicePdf } from "@/lib/pdf/school-pdf";
import { getSchoolInvoice } from "@/lib/services/schools/school-billing.service";

export const dynamic = "force-dynamic";

/** Staff with billing access; RLS limits the branch. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ invoiceId: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!hasPermission(user.roles, "billing:read")) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const { invoiceId } = await params;
  if (!z.uuid().safeParse(invoiceId).success) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const inv = await withRLS(user, (tx) => getSchoolInvoice(tx, invoiceId));
  if (!inv) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return pdfResponse(buildSchoolInvoicePdf(inv), inv.number, request.nextUrl.searchParams.has("download"));
}
