/** Pure rules for WhatsApp attachments: what they are and how we may serve them. Unit-tested. */

export type MediaKind = "image" | "sticker" | "video" | "audio" | "file";

export interface MediaInfo {
  mime: string;
  filename: string | null;
  size: number | null;
}

/** WhatsApp stickers are WebP; WA Engine names them sticker_…. */
export function mediaKind(mime: string, filename?: string | null): MediaKind {
  const m = mime.toLowerCase();
  if (m === "image/webp" && /^sticker/i.test(filename ?? "")) return "sticker";
  if (m.startsWith("image/")) return "image";
  if (m.startsWith("video/")) return "video";
  if (m.startsWith("audio/")) return "audio";
  return "file";
}

/** WA Engine's body for a media message without a caption, e.g. "[Media: image]". */
export function isMediaPlaceholder(body: string, filename?: string | null): boolean {
  const b = body.trim();
  return /^\[media(?::\s*[\w-]+)?\]$/i.test(b) || (!!filename && b === filename);
}

const LABEL: Record<MediaKind, string> = {
  image: "📷 Foto",
  sticker: "Stiker",
  video: "🎬 Video",
  audio: "🎤 Pesan suara",
  file: "📎 File",
};

/** One-line text for lists and for the AI: the caption, or what was sent. */
export function describeMessage(body: string, media: { mime: string | null; filename: string | null }): string {
  if (!media.mime) return body;
  const kind = mediaKind(media.mime, media.filename);
  const label = kind === "file" && media.filename ? `📎 ${media.filename}` : LABEL[kind];
  return isMediaPlaceholder(body, media.filename) || !body.trim() ? label : `${label} · ${body}`;
}

/**
 * Types a browser may render inline from our own origin. Anything else (HTML, SVG,
 * scripts…) is sent as a download so a crafted attachment cannot run in the app.
 */
const INLINE_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "video/mp4",
  "video/3gpp",
  "video/webm",
  "audio/ogg",
  "audio/mpeg",
  "audio/mp4",
  "audio/aac",
  "audio/amr",
  "application/pdf",
]);

export function servedContentType(mime: string): { type: string; inline: boolean } {
  const base = mime.toLowerCase().split(";")[0].trim();
  return INLINE_TYPES.has(base) ? { type: base, inline: true } : { type: "application/octet-stream", inline: false };
}

/** Reads attachment info from a list_whatsapp_messages row. */
export function parseMediaInfo(row: Record<string, unknown>): MediaInfo | null {
  if (row.has_attachment !== true || typeof row.attachment_mime !== "string" || !row.attachment_mime) return null;
  const size = Number(row.attachment_size);
  return {
    mime: row.attachment_mime.slice(0, 100),
    filename: typeof row.attachment_filename === "string" && row.attachment_filename ? row.attachment_filename.slice(0, 255) : null,
    size: Number.isFinite(size) && size >= 0 ? Math.round(size) : null,
  };
}

export function formatBytes(n: number | null | undefined): string {
  if (!n) return "";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}
