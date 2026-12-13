import { getCurrentUser } from "@/lib/auth/session";
import { hasPermission } from "@/lib/auth/permissions";
import { prisma } from "@/lib/db/prisma";
import { readProofFile } from "@/lib/services/registration/proof-files";

export const dynamic = "force-dynamic";

/** Staff view of an uploaded transfer proof (billing:read for the registration's branch). */
export async function GET(_req: Request, { params }: { params: Promise<{ proofId: string }> }) {
  const user = await getCurrentUser();
  if (!user) return new Response("Please sign in.", { status: 401 });
  const { proofId } = await params;
  if (!/^[0-9a-f-]{36}$/.test(proofId)) return new Response("Not found.", { status: 404 });

  const proof = await prisma.registrationTransferProof.findUnique({
    where: { id: proofId },
    select: { fileName: true, mimeType: true, registration: { select: { branchId: true } } },
  });
  if (!proof || !hasPermission(user.roles, "billing:read", proof.registration.branchId)) {
    return new Response("Not found.", { status: 404 });
  }
  try {
    const buf = await readProofFile(proof.fileName);
    return new Response(new Uint8Array(buf), {
      headers: {
        "Content-Type": proof.mimeType,
        "Content-Disposition": "inline",
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
        // Images get a locked-down CSP; PDFs skip it so the browser's PDF viewer still works.
        ...(proof.mimeType.startsWith("image/")
          ? { "Content-Security-Policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox" }
          : {}),
      },
    });
  } catch {
    return new Response("File not found.", { status: 404 });
  }
}
