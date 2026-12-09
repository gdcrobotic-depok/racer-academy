import { FileText, Download } from "lucide-react";
import { formatBytes, mediaKind } from "@/lib/services/whatsapp/media";
import { cn } from "@/lib/utils/cn";

/** Photo, sticker, video, voice note or file of a WhatsApp message, loaded from /api/inbox/media. */
export function MessageMedia({
  messageId,
  mime,
  filename,
  size,
  outbound,
}: {
  messageId: string;
  mime: string;
  filename: string | null;
  size: number | null;
  outbound: boolean;
}) {
  const src = `/api/inbox/media/${messageId}`;
  const kind = mediaKind(mime, filename);

  if (kind === "sticker") {
    // eslint-disable-next-line @next/next/no-img-element -- authenticated, uncacheable by next/image
    return <img src={src} alt="Stiker" loading="lazy" className="size-32 object-contain" />;
  }

  if (kind === "image") {
    return (
      <a href={src} target="_blank" rel="noopener" className="-mx-1 -mt-0.5 mb-1 block overflow-hidden rounded-md">
        {/* eslint-disable-next-line @next/next/no-img-element -- authenticated, uncacheable by next/image */}
        <img src={src} alt={filename ?? "Foto"} loading="lazy" className="max-h-80 w-full bg-muted object-cover" />
      </a>
    );
  }

  if (kind === "video") {
    return (
      <video src={src} controls preload="metadata" className="-mx-1 -mt-0.5 mb-1 max-h-80 w-full rounded-md bg-black">
        <a href={src}>Unduh video</a>
      </video>
    );
  }

  if (kind === "audio") {
    return <audio src={src} controls preload="none" className="mb-1 w-64 max-w-full" />;
  }

  return (
    <a
      href={src}
      target="_blank"
      rel="noopener"
      className={cn(
        "mb-1 flex items-center gap-2 rounded-md border px-2 py-1.5",
        outbound ? "border-primary-foreground/30" : "bg-muted/50",
      )}
    >
      <FileText className="size-5 shrink-0" />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{filename ?? "File"}</span>
        <span className="text-[11px] opacity-70">{[mime.split("/")[1]?.toUpperCase(), formatBytes(size)].filter(Boolean).join(" · ")}</span>
      </span>
      <Download className="size-4 shrink-0" />
    </a>
  );
}
