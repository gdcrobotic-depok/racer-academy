import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { hasPermission } from "@/lib/auth/permissions";
import { getCurrentUser } from "@/lib/auth/session";
import { withRLS } from "@/lib/db/with-rls";
import { pdfResponse } from "@/lib/pdf/invoice-pdf";
import { buildContractPdf } from "@/lib/pdf/school-pdf";
import { getContract } from "@/lib/services/schools/contract.service";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest, { params }: { params: Promise<{ contractId: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!hasPermission(user.roles, "schools:read")) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const { contractId } = await params;
  if (!z.uuid().safeParse(contractId).success) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const c = await withRLS(user, (tx) => getContract(tx, contractId));
  if (!c) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return pdfResponse(buildContractPdf(c), c.number, request.nextUrl.searchParams.has("download"));
}
