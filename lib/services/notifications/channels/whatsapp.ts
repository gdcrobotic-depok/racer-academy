import "server-only";
import { env } from "@/lib/env";
import { sendViaWaEngine } from "@/lib/services/whatsapp/wa-engine";
import { DeliveryError } from "../types";

export interface WhatsAppMessage {
  to: string; // E.164
  body: string;
  templateName?: string;
  templateParams: string[];
  locale: string;
}

/**
 * Sends through the configured provider (WHATSAPP_PROVIDER):
 * - "waengine": WA Engine MCP gateway, free text (template name ignored).
 * - "meta": WhatsApp Business Cloud API. Business-initiated messages (reminders) must use
 *   a pre-approved template; plain text only works inside the 24h customer-service window.
 */
export async function sendWhatsApp(msg: WhatsAppMessage): Promise<{ providerMessageId: string; status: string }> {
  if (env.NOTIFICATION_DRIVER === "log") {
    console.info(`[whatsapp:log] provider=${env.WHATSAPP_PROVIDER} to=${msg.to} template=${msg.templateName ?? "-"}\n${msg.body}`);
    return { providerMessageId: `log-${crypto.randomUUID()}`, status: "logged" };
  }

  if (env.WHATSAPP_PROVIDER === "waengine") return sendViaWaEngine(msg.to, msg.body);

  const to = msg.to.replace(/^\+/, "");
  const payload = msg.templateName
    ? {
        messaging_product: "whatsapp",
        to,
        type: "template",
        template: {
          name: msg.templateName,
          language: { code: msg.locale === "id" ? "id" : "en" },
          components: [{ type: "body", parameters: msg.templateParams.map((text) => ({ type: "text", text })) }],
        },
      }
    : { messaging_product: "whatsapp", to, type: "text", text: { body: msg.body, preview_url: true } };

  let res: Response;
  try {
    res = await fetch(
      `https://graph.facebook.com/${env.WHATSAPP_API_VERSION}/${env.WHATSAPP_PHONE_NUMBER_ID}/messages`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${env.WHATSAPP_ACCESS_TOKEN}`, "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(10_000),
      },
    );
  } catch (error) {
    throw new DeliveryError(`WhatsApp request failed: ${(error as Error).message}`, false);
  }

  const data = (await res.json().catch(() => ({}))) as {
    messages?: { id: string }[];
    error?: { message?: string; code?: number };
  };

  if (!res.ok) {
    // 4xx (except rate limit) = bad number / template / payload → retrying will not help.
    const permanent = res.status >= 400 && res.status < 500 && res.status !== 429;
    throw new DeliveryError(`WhatsApp ${res.status}: ${data.error?.message ?? "unknown error"}`, permanent);
  }

  const id = data.messages?.[0]?.id;
  if (!id) throw new DeliveryError("WhatsApp response had no message id", false);
  return { providerMessageId: id, status: "sent" };
}
