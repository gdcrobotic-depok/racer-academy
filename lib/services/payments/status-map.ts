import { createHash, createHmac } from "node:crypto";
import type { PaymentStatusValue } from "./types";

/**
 * Midtrans transaction_status → our status.
 * https://docs.midtrans.com/docs/https-notification-webhooks — "capture" is only final
 * for card payments when fraud_status is "accept".
 */
export function mapMidtransStatus(transactionStatus: string, fraudStatus?: string | null): PaymentStatusValue {
  switch (transactionStatus) {
    case "capture":
      if (fraudStatus === "challenge") return "PENDING";
      if (fraudStatus === "deny") return "FAILED";
      return "SUCCEEDED";
    case "settlement":
      return "SUCCEEDED";
    case "pending":
    case "authorize":
      return "PENDING";
    case "deny":
    case "failure":
      return "FAILED";
    case "cancel":
      return "CANCELLED";
    case "expire":
      return "EXPIRED";
    case "refund":
    case "partial_refund":
      return "REFUNDED";
    default:
      return "PENDING";
  }
}

/** SHA512(order_id + status_code + gross_amount + server_key), hex. */
export function midtransSignature(orderId: string, statusCode: string, grossAmount: string, serverKey: string): string {
  return createHash("sha512").update(`${orderId}${statusCode}${grossAmount}${serverKey}`).digest("hex");
}

/** Xendit Invoice status → our status. */
export function mapXenditInvoiceStatus(status: string): PaymentStatusValue {
  switch (status.toUpperCase()) {
    case "PAID":
    case "SETTLED":
      return "SUCCEEDED";
    case "EXPIRED":
      return "EXPIRED";
    case "PENDING":
    default:
      return "PENDING";
  }
}

/** Mock gateway signature (dev only), HMAC with the app secret. */
export function mockSignature(secret: string, orderId: string, status: string, amount: number): string {
  return createHmac("sha256", secret).update(`${orderId}:${status}:${amount}`).digest("hex");
}

/**
 * Midtrans settlement_time / transaction_time are "YYYY-MM-DD HH:mm:ss" in WIB (UTC+7).
 */
export function parseMidtransTime(value: string | null | undefined): Date | null {
  if (!value || !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value)) return null;
  return new Date(`${value.replace(" ", "T")}+07:00`);
}
