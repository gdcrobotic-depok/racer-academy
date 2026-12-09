import "server-only";
import { env } from "@/lib/env";
import { safeEqual } from "@/lib/utils/crypto";
import { mockSignature } from "./status-map";
import type { ChargeResult, CreateChargeInput, GatewayNotification, PaymentGateway, PaymentStatusValue } from "./types";

/**
 * Local development gateway: the "checkout" is /pay/mock/[orderId], where a developer
 * chooses the outcome. Notifications are HMAC-signed with APP_SECRET and go through the
 * exact same processing path as real webhooks. Disabled in production by env.ts.
 */

export interface MockNotificationBody {
  orderId: string;
  status: PaymentStatusValue;
  amount: number;
  signature: string;
}

export function buildMockNotification(orderId: string, status: PaymentStatusValue, amount: number): MockNotificationBody {
  return { orderId, status, amount, signature: mockSignature(env.APP_SECRET, orderId, status, amount) };
}

export const mockGateway: PaymentGateway = {
  provider: "MOCK",

  async createCharge(input: CreateChargeInput): Promise<ChargeResult> {
    return {
      externalId: `mock_${input.orderId}`,
      redirectUrl: `${env.APP_URL}/pay/mock/${encodeURIComponent(input.orderId)}`,
      expiresAt: new Date(Date.now() + input.expiryMinutes * 60_000),
      raw: { mock: true },
    };
  },

  async parseNotification({ rawBody }): Promise<GatewayNotification> {
    const body = JSON.parse(rawBody) as MockNotificationBody;
    const expected = mockSignature(env.APP_SECRET, body.orderId, body.status, body.amount);
    return {
      signatureValid: env.PAYMENT_PROVIDER === "mock" && safeEqual(body.signature ?? "", expected),
      eventKey: `${body.orderId}:${body.status}`,
      status: body.status,
      orderId: body.orderId,
      externalId: `mock_${body.orderId}`,
      amount: body.amount,
      paidAt: body.status === "SUCCEEDED" ? new Date() : null,
      feeAmount: 0,
      channel: "mock",
      raw: body,
    };
  },

  async fetchStatus() {
    return null;
  },
};
