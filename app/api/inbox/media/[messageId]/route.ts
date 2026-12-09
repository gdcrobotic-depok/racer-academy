import { NextResponse } from "next/server";
import { z } from "zod";
import { hasPermission } from "@/lib/auth/permissions";
import { getCurrentUser } from "@/lib/auth/session";
import { withRLS } from "@/lib/db/with-rls";
import { servedContentType } from "@/lib/services/whatsapp/media";
import { fetchWaEngineAttachment } from "@/lib/services/whatsapp/wa-engine";

export const dynamic = "force-dynamic";

/**
 * A WhatsApp photo / sticker / video / file, fetched from WA Engine on demand.
 * Staff with Inbox access only; RLS decides whether they may see this chat.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ messageId: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!hasPermission(user.roles, "inbox:access")) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const { messageId } = await params;
  if (!z.uuid().safeParse(messageId).success) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const message = await withRLS(user, (tx) =>
    tx.whatsAppMessage.findUnique({
      where: { id: messageId },
      select: { externalId: true, branchId: true, mediaMime: true, mediaFilename: true },
    }),
  );
  const waId = message?.externalId?.match(/^wae-in-(\d+)$/)?.[1];
  if (!message?.mediaMime || !waId) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (!hasPermission(user.roles, "inbox:access", message.branchId ?? undefined)) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  let file: Awaited<ReturnType<typeof fetchWaEngineAttachment>>;
  try {
    file = await fetchWaEngineAttachment(Number(waId));
  } catch (error) {
    console.error(`[inbox] attachment ${messageId} failed`, error);
    return NextResponse.json({ error: "Attachment not available" }, { status: 502 });
  }

  const { type, inline } = servedContentType(message.mediaMime);
  const filename = (message.mediaFilename ?? file.filename ?? "lampiran").replace(/[^\w.\- ]/g, "_");
  return new NextResponse(new Uint8Array(file.bytes), {
    headers: {
      "Content-Type": type,
      "Content-Length": String(file.bytes.length),
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${filename}"`,
      // WhatsApp files never change: let the browser keep them, but never a shared cache.
      "Cache-Control": "private, max-age=604800, immutable",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'; sandbox",
    },
  });
}
