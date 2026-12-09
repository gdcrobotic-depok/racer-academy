import "server-only";
import { env } from "@/lib/env";
import { midtransGateway } from "./midtrans.adapter";
import { mockGateway } from "./mock.adapter";
import type { GatewayProvider, PaymentGateway } from "./types";
import { xenditGateway } from "./xendit.adapter";

const GATEWAYS: Record<GatewayProvider, PaymentGateway> = {
  MIDTRANS: midtransGateway,
  XENDIT: xenditGateway,
  MOCK: mockGateway,
};

/** Gateway for new charges (configured provider). */
export function getActiveGateway(): PaymentGateway {
  return GATEWAYS[env.PAYMENT_PROVIDER === "midtrans" ? "MIDTRANS" : env.PAYMENT_PROVIDER === "xendit" ? "XENDIT" : "MOCK"];
}

/** Gateway that owns an existing payment / incoming webhook (may differ after a switch). */
export function getGateway(provider: GatewayProvider): PaymentGateway {
  return GATEWAYS[provider];
}

export type { GatewayProvider, PaymentGateway } from "./types";
