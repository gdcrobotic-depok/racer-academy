import "server-only";
import { env } from "@/lib/env";
import { DeliveryError } from "../types";

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
  /** Passed as Idempotency-Key so a retried job never sends twice. */
  idempotencyKey: string;
}

/** Resend REST API. */
export async function sendEmail(msg: EmailMessage): Promise<{ providerMessageId: string }> {
  // No Resend key yet: emails stay log-only even when WhatsApp is live.
  if (env.NOTIFICATION_DRIVER === "log" || !env.RESEND_API_KEY) {
    console.info(`[email:log] to=${msg.to} subject="${msg.subject}"\n${msg.text}`);
    return { providerMessageId: `log-${crypto.randomUUID()}` };
  }

  let res: Response;
  try {
    res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        "Content-Type": "application/json",
        "Idempotency-Key": msg.idempotencyKey,
      },
      body: JSON.stringify({ from: env.EMAIL_FROM, to: [msg.to], subject: msg.subject, text: msg.text, html: msg.html }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch (error) {
    throw new DeliveryError(`Email request failed: ${(error as Error).message}`, false);
  }

  const data = (await res.json().catch(() => ({}))) as { id?: string; message?: string };
  if (!res.ok) {
    const permanent = res.status >= 400 && res.status < 500 && res.status !== 429;
    throw new DeliveryError(`Email ${res.status}: ${data.message ?? "unknown error"}`, permanent);
  }
  if (!data.id) throw new DeliveryError("Email response had no id", false);
  return { providerMessageId: data.id };
}
