/**
 * Pure helpers for talking to the WA Engine MCP server (JSON-RPC 2.0 over MCP
 * "Streamable HTTP"). No I/O and no server-only imports, so they are unit-tested.
 */
import { parsePhoneNumberFromString } from "libphonenumber-js";
import { parseMediaInfo, type MediaInfo } from "./media";

export const MCP_PROTOCOL_VERSION = "2025-03-26";

export interface JsonRpcRequest {
  jsonrpc: "2.0";
  id?: number;
  method: string;
  params?: Record<string, unknown>;
}

export interface JsonRpcResponse {
  jsonrpc: "2.0";
  id?: number | string | null;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

export class McpProtocolError extends Error {
  constructor(
    message: string,
    /** True when retrying the same call later may succeed. */
    public readonly transient: boolean,
  ) {
    super(message);
    this.name = "McpProtocolError";
  }
}

/**
 * Streamable HTTP servers answer a POST either with one JSON body or with an SSE
 * stream (`data: {...}` events). Returns the JSON-RPC response whose id matches.
 */
export function parseRpcResponse(contentType: string | null, text: string, id: number): JsonRpcResponse {
  const messages: JsonRpcResponse[] = [];

  if ((contentType ?? "").includes("text/event-stream")) {
    // Events are separated by a blank line; an event's data may span several `data:` lines.
    for (const event of text.split(/\r?\n\r?\n/)) {
      const data = event
        .split(/\r?\n/)
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice(5).replace(/^ /, ""))
        .join("\n");
      if (!data) continue;
      try {
        messages.push(JSON.parse(data) as JsonRpcResponse);
      } catch {
        // Non-JSON keep-alive or comment: ignore.
      }
    }
  } else {
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new McpProtocolError(`MCP server returned non-JSON (${text.slice(0, 120)})`, true);
    }
    messages.push(...((Array.isArray(parsed) ? parsed : [parsed]) as JsonRpcResponse[]));
  }

  const match = messages.find((m) => m && m.id === id);
  if (!match) throw new McpProtocolError("MCP server sent no response for the request", true);
  return match;
}

export interface ToolCallOutcome {
  isError: boolean;
  /** Concatenated text content. */
  text: string;
  /** Best-effort structured value: structuredContent, else the text parsed as JSON. */
  data: unknown;
  /** Image blocks (base64), e.g. a photo or sticker returned by get_whatsapp_message_attachment. */
  images: { data: string; mimeType: string }[];
}

/** Normalises an MCP `tools/call` result. */
export function parseToolResult(result: unknown): ToolCallOutcome {
  const r = (result ?? {}) as {
    content?: { type?: string; text?: string; data?: string; mimeType?: string }[];
    structuredContent?: unknown;
    isError?: boolean;
  };
  const text = (r.content ?? [])
    .filter((c) => c?.type === "text" && typeof c.text === "string")
    .map((c) => c.text as string)
    .join("\n");

  let data: unknown = r.structuredContent;
  if (data === undefined && text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }
  data = unwrapResult(data);

  const images = (r.content ?? [])
    .filter((c) => c?.type === "image" && typeof c.data === "string")
    .map((c) => ({ data: c.data as string, mimeType: typeof c.mimeType === "string" ? c.mimeType : "application/octet-stream" }));

  return { isError: Boolean(r.isError), text, data, images };
}

/** WA Engine wraps payloads as {"result": "<json string>"}; peel that off. */
function unwrapResult(value: unknown): unknown {
  if (value && typeof value === "object" && !Array.isArray(value) && "result" in value) {
    const inner = (value as { result: unknown }).result;
    if (typeof inner === "string") {
      try {
        return JSON.parse(inner);
      } catch {
        return inner;
      }
    }
    return inner;
  }
  return value;
}

/**
 * A WhatsApp contact id as stored in whatsapp_messages.contact_phone:
 * - "+628123…" when WhatsApp exposes the real number (E.164), or
 * - "lid:166731318341739" when it only gives a LID, the privacy id WhatsApp uses for
 *   people who are not saved contacts. A LID cannot be matched to a parent's phone.
 */
export const LID_PREFIX = "lid:";

export function isLidContact(contactId: string): boolean {
  return contactId.startsWith(LID_PREFIX);
}

/** For screens: the phone, or a short label for a hidden number. */
export function formatContactId(contactId: string): string {
  return isLidContact(contactId) ? `Nomor tersembunyi (WA ID …${contactId.slice(-4)})` : contactId;
}

/** WA Engine wants bare digits (628123… or the LID digits), no plus sign. */
export function toWaEngineNumber(contactId: string): string {
  return contactId.replace(/\D/g, "");
}

/** Phone as WA Engine reports it (628123…) → E.164, or null if it is not a valid number. */
export function fromWaEngineNumber(raw: string | null | undefined): string | null {
  const digits = (raw ?? "").replace(/\D/g, "");
  // LIDs seen so far are 14–15 digits. Real numbers: up to 13 digits, or 14 for the
  // longest Indonesian mobiles (628 + 11 digits).
  if (digits.length < 8 || digits.length > 14) return null;
  if (digits.length === 14 && !digits.startsWith("628")) return null;
  const phone = parsePhoneNumberFromString(`+${digits}`);
  return phone?.isValid() ? phone.number : null;
}

/** WA Engine chat id → contact id (E.164 phone or "lid:<digits>"), null if unusable. */
export function contactIdFromWaEngine(raw: unknown): string | null {
  const digits = String(raw ?? "").replace(/\D/g, "");
  if (digits.length < 8) return null;
  // Some LIDs are valid numbers of other countries by accident, so only +62 counts as a
  // phone here. (A known foreign customer is still recognised: see resolveChatIds.)
  return (digits.startsWith("62") ? fromWaEngineNumber(digits) : null) ?? `${LID_PREFIX}${digits}`;
}

export interface WaEngineMessage {
  externalId: string;
  direction: "incoming" | "outgoing";
  /** The other party: E.164 phone or "lid:<digits>" (see contactIdFromWaEngine). */
  contactPhone: string;
  contactName: string | null;
  /** Our own WhatsApp number as WA Engine reports it (digits), e.g. 08151658880. */
  senderPhone: string | null;
  body: string;
  /** Lower-cased: received (in); queued → sending → sent | failed (out). */
  status: string | null;
  errorMessage: string | null;
  createdAt: Date;
  /** Photo, sticker, video, voice note or file attached to the message. */
  media: MediaInfo | null;
}

/** Outgoing statuses after which WA Engine will not change its mind. */
export function isFinalSendStatus(status: string | null | undefined): boolean {
  return status === "sent" || status === "failed" || status === "delivered" || status === "read";
}

/** Send errors that no retry will fix (unknown / unregistered number, bad payload). */
export function isPermanentSendError(message: string): boolean {
  return /no lid|invalid|not (?:on|registered)|tidak terdaftar|not allowed|forbidden|not a whatsapp/i.test(message);
}

/** Validates the list_whatsapp_messages payload; rows that cannot be mapped are dropped. */
export function parseWaEngineMessages(data: unknown): WaEngineMessage[] {
  if (!Array.isArray(data)) {
    throw new McpProtocolError("list_whatsapp_messages did not return a list", false);
  }

  const out: WaEngineMessage[] = [];
  for (const row of data as Record<string, unknown>[]) {
    if (!row || row.id === undefined || row.id === null) continue;
    const direction = row.direction === "outgoing" ? "outgoing" : row.direction === "incoming" ? "incoming" : null;
    if (!direction) continue;

    // `phone_number` is always the other party's chat id (sender for incoming, recipient
    // for outgoing). `sender_phone` on incoming rows is our own WA Engine account, and
    // `sender_name` is the sender's WhatsApp display name (seen 2026-12-04).
    const contactPhone = contactIdFromWaEngine(row.phone_number);
    if (!contactPhone) continue;

    const created = new Date(String(row.created_at ?? ""));
    out.push({
      externalId: String(row.id),
      direction,
      contactPhone,
      senderPhone: typeof row.sender_phone === "string" && row.sender_phone ? row.sender_phone.replace(/\D/g, "") : null,
      contactName:
        direction === "incoming" && typeof row.sender_name === "string" && row.sender_name.trim() ? row.sender_name.trim() : null,
      body: typeof row.body === "string" ? row.body : "",
      status: typeof row.status === "string" ? row.status.toLowerCase() : null,
      errorMessage: typeof row.error_message === "string" && row.error_message ? row.error_message : null,
      createdAt: Number.isNaN(created.getTime()) ? new Date() : created,
      media: parseMediaInfo(row),
    });
  }
  return out;
}

/** Pulls a message id out of a send_whatsapp_message result, whatever its shape. */
export function extractSentMessageId(data: unknown): string | null {
  if (data && typeof data === "object") {
    const d = data as Record<string, unknown>;
    for (const key of ["id", "message_id", "messageId"]) {
      if (typeof d[key] === "string" || typeof d[key] === "number") return String(d[key]);
    }
    if (d.message && typeof d.message === "object") return extractSentMessageId(d.message);
  }
  if (typeof data === "string") {
    const m = data.match(/\b(?:id|message_id)["'\s:=]+([\w-]+)/i);
    if (m) return m[1];
  }
  return null;
}

/** True when a send result reports failure even though the tool call itself succeeded. */
export function sendResultFailed(data: unknown): string | null {
  if (data && typeof data === "object") {
    const d = data as Record<string, unknown>;
    if (d.success === false || d.ok === false || d.status === "failed" || d.status === "error") {
      return String(d.error_message ?? d.error ?? d.message ?? "WA Engine reported a failed send");
    }
    if (typeof d.error === "string" && d.error) return d.error;
  }
  return null;
}

/** True when an outgoing message went to our own number (connection tests). */
export function isOwnNumber(contactId: string, senderPhone: string | null): boolean {
  const own = (senderPhone ?? "").replace(/^0+/, "").replace(/^62/, "");
  return own.length >= 8 && toWaEngineNumber(contactId).replace(/^62/, "") === own;
}
