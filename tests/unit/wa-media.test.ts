import { describe, expect, it } from "vitest";
import { describeMessage, isMediaPlaceholder, mediaKind, servedContentType } from "@/lib/services/whatsapp/media";
import { parseToolResult, parseWaEngineMessages } from "@/lib/services/whatsapp/wa-engine-protocol";

describe("WhatsApp media", () => {
  it("reads attachment info from WA Engine rows (as seen 2026-12-09)", () => {
    const [photo, text] = parseWaEngineMessages([
      {
        id: 569,
        direction: "incoming",
        phone_number: "6281584782888",
        sender_name: "Rio Anugrah",
        body: "Test Kirim Gambar",
        has_attachment: true,
        attachment_filename: "image_8F8A0C81FB5FE912.jpg",
        attachment_mime: "image/jpeg",
        attachment_size: 27937,
        status: "received",
        created_at: "2026-12-09T03:52:24+00:00",
      },
      { id: 570, direction: "incoming", phone_number: "6281584782888", body: "halo", has_attachment: false, created_at: "2026-12-09T03:53:00+00:00" },
    ]);
    expect(photo.media).toEqual({ mime: "image/jpeg", filename: "image_8F8A0C81FB5FE912.jpg", size: 27937 });
    expect(text.media).toBeNull();
  });

  it("keeps image blocks of a tool result", () => {
    const outcome = parseToolResult({
      content: [
        { type: "text", text: JSON.stringify({ message_id: 569, mime: "image/jpeg" }) },
        { type: "image", data: "AAAA", mimeType: "image/jpeg" },
      ],
    });
    expect(outcome.images).toEqual([{ data: "AAAA", mimeType: "image/jpeg" }]);
    expect((outcome.data as { mime: string }).mime).toBe("image/jpeg");
  });

  it("knows the kind of each attachment", () => {
    expect(mediaKind("image/jpeg")).toBe("image");
    expect(mediaKind("image/webp", "sticker_12.webp")).toBe("sticker");
    expect(mediaKind("video/mp4")).toBe("video");
    expect(mediaKind("audio/ogg; codecs=opus")).toBe("audio");
    expect(mediaKind("application/pdf", "Surat.pdf")).toBe("file");
  });

  it("hides WA Engine's placeholder text but keeps real captions", () => {
    expect(isMediaPlaceholder("[Media: image]")).toBe(true);
    expect(isMediaPlaceholder("Surat.pdf", "Surat.pdf")).toBe(true);
    expect(isMediaPlaceholder("Test Kirim Gambar")).toBe(false);
    expect(describeMessage("[Media: image]", { mime: "image/jpeg", filename: null })).toBe("📷 Foto");
    expect(describeMessage("Test", { mime: "image/jpeg", filename: null })).toBe("📷 Foto · Test");
    expect(describeMessage("Surat.pdf", { mime: "application/pdf", filename: "Surat.pdf" })).toBe("📎 Surat.pdf");
    expect(describeMessage("halo", { mime: null, filename: null })).toBe("halo");
  });

  it("never serves active content inline", () => {
    expect(servedContentType("image/jpeg")).toEqual({ type: "image/jpeg", inline: true });
    expect(servedContentType("audio/ogg; codecs=opus")).toEqual({ type: "audio/ogg", inline: true });
    expect(servedContentType("text/html")).toEqual({ type: "application/octet-stream", inline: false });
    expect(servedContentType("image/svg+xml")).toEqual({ type: "application/octet-stream", inline: false });
  });
});
