import "server-only";
import { DeliveryError } from "@/lib/services/notifications/types";
import { callWaEngineTool } from "./wa-engine-client";
import {
  extractSentMessageId,
  isPermanentSendError,
  McpProtocolError,
  parseWaEngineMessages,
  sendResultFailed,
  toWaEngineNumber,
  type ToolCallOutcome,
  type WaEngineMessage,
} from "./wa-engine-protocol";

/**
 * WA Engine (WhatsApp gateway exposed as an MCP server). Sends free text: no Meta
 * template approval needed, so every notification template body goes out as written.
 */
export async function sendViaWaEngine(toE164: string, body: string): Promise<{ providerMessageId: string; status: string }> {
  let outcome: ToolCallOutcome;
  try {
    outcome = await callWaEngineTool("send_whatsapp_message", { phone_number: toWaEngineNumber(toE164), body });
  } catch (error) {
    if (error instanceof McpProtocolError) throw new DeliveryError(error.message, !error.transient);
    throw new DeliveryError(`WA Engine send failed: ${(error as Error).message}`, false);
  }

  const failure = outcome.isError ? outcome.text || "WA Engine rejected the message" : sendResultFailed(outcome.data);
  if (failure) {
    // A rejected number or body will not get better by retrying; anything else might.
    throw new DeliveryError(`WA Engine: ${failure.slice(0, 500)}`, isPermanentSendError(failure));
  }

  // WA Engine sends in the background: "queued" now, sent/failed later (see syncOutboundStatuses).
  const d = outcome.data as { status?: unknown } | null;
  const status = typeof d?.status === "string" ? d.status.toLowerCase() : "queued";
  return { providerMessageId: `wae-${extractSentMessageId(outcome.data) ?? crypto.randomUUID()}`, status };
}

/** Latest messages WA Engine has synced (newest first, at most `limit`). */
export async function listWaEngineMessages(opts: { direction?: "incoming" | "outgoing"; limit?: number } = {}): Promise<WaEngineMessage[]> {
  const outcome = await callWaEngineTool("list_whatsapp_messages", {
    limit: opts.limit ?? 100,
    ...(opts.direction ? { direction: opts.direction } : {}),
  });
  if (outcome.isError) throw new McpProtocolError(`list_whatsapp_messages failed: ${outcome.text.slice(0, 300)}`, true);
  return parseWaEngineMessages(outcome.data);
}

/** A message's attachment as WA Engine stores it. Photos and stickers come as image blocks, the rest as base64. */
export async function fetchWaEngineAttachment(waEngineMessageId: number): Promise<{ bytes: Buffer; mime: string; filename: string | null }> {
  const outcome = await callWaEngineTool("get_whatsapp_message_attachment", { message_id: waEngineMessageId }, { timeoutMs: 60_000 });
  if (outcome.isError) throw new McpProtocolError(`Attachment not available: ${outcome.text.slice(0, 200)}`, false);

  const meta = (outcome.data && typeof outcome.data === "object" ? outcome.data : {}) as Record<string, unknown>;
  const filename = typeof meta.filename === "string" ? meta.filename : null;
  const image = outcome.images[0];
  const base64 = image?.data ?? (typeof meta.data_base64 === "string" ? meta.data_base64 : null);
  if (!base64) throw new McpProtocolError("WA Engine returned no file for this message", false);
  const mime = typeof meta.mime === "string" ? meta.mime : (image?.mimeType ?? "application/octet-stream");
  return { bytes: Buffer.from(base64, "base64"), mime, filename };
}
