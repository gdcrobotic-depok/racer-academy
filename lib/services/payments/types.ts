import type { GatewayMethodValue } from "@/lib/constants/billing";

export type PaymentStatusValue = "PENDING" | "SUCCEEDED" | "FAILED" | "EXPIRED" | "CANCELLED" | "REFUNDED";
export type GatewayProvider = "MIDTRANS" | "XENDIT" | "MOCK";

export interface CreateChargeInput {
  /** Our unique reference, sent to the gateway (Midtrans order_id / Xendit external_id). */
  orderId: string;
  amount: number;
  method: GatewayMethodValue;
  description: string;
  invoiceNumber: string;
  customer: { name: string; email: string | null; phone: string };
  expiryMinutes: number;
  /** Where the gateway sends the parent after paying. */
  returnUrl: string;
}

export interface ChargeResult {
  externalId: string | null;
  redirectUrl: string;
  expiresAt: Date;
  /** Sanitised response, stored for support. */
  raw: Record<string, unknown>;
}

/** A gateway's status for one charge, normalised. */
export interface GatewayStatus {
  status: PaymentStatusValue;
  orderId: string | null;
  externalId: string | null;
  amount: number | null;
  paidAt: Date | null;
  feeAmount: number | null;
  channel: string | null;
}

export interface GatewayNotification extends GatewayStatus {
  signatureValid: boolean;
  /** Stable per (charge, status) so redelivered webhooks are processed once. */
  eventKey: string;
  raw: unknown;
}

export interface PaymentGateway {
  provider: GatewayProvider;
  createCharge(input: CreateChargeInput): Promise<ChargeResult>;
  parseNotification(input: { headers: Headers; rawBody: string }): Promise<GatewayNotification>;
  /** Reconciliation: ask the gateway directly. null = gateway doesn't know the charge. */
  fetchStatus(ref: { orderId: string; externalId: string | null }): Promise<GatewayStatus | null>;
}

export class GatewayError extends Error {
  constructor(
    message: string,
    public readonly retryable: boolean,
  ) {
    super(message);
    this.name = "GatewayError";
  }
}
