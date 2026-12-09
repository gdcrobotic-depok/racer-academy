import "server-only";
import { env } from "@/lib/env";
import type { GatewayMethodValue } from "@/lib/constants/billing";
import { safeEqual } from "@/lib/utils/crypto";
import { mapMidtransStatus, midtransSignature, parseMidtransTime } from "./status-map";
import {
  GatewayError,
  type ChargeResult,
  type CreateChargeInput,
  type GatewayNotification,
  type GatewayStatus,
  type PaymentGateway,
} from "./types";

/** Midtrans Snap: one hosted checkout covering QRIS, VA, e-wallets and cards. */

const SNAP_URL = () => (env.MIDTRANS_IS_PRODUCTION ? "https://app.midtrans.com" : "https://app.sandbox.midtrans.com");
const API_URL = () => (env.MIDTRANS_IS_PRODUCTION ? "https://api.midtrans.com" : "https://api.sandbox.midtrans.com");

const ENABLED_PAYMENTS: Record<GatewayMethodValue, string[]> = {
  QRIS: ["other_qris"],
  VIRTUAL_ACCOUNT: ["bca_va", "bni_va", "bri_va", "permata_va", "echannel", "other_va"],
  E_WALLET: ["gopay", "shopeepay"],
  CREDIT_CARD: ["credit_card"],
};

function authHeader() {
  return `Basic ${Buffer.from(`${env.MIDTRANS_SERVER_KEY}:`).toString("base64")}`;
}

async function call<T>(url: string, init: RequestInit): Promise<{ status: number; body: T }> {
  let res: Response;
  try {
    res = await fetch(url, {
      ...init,
      headers: { Authorization: authHeader(), "Content-Type": "application/json", Accept: "application/json", ...init.headers },
      signal: AbortSignal.timeout(15_000),
    });
  } catch (error) {
    throw new GatewayError(`Midtrans unreachable: ${(error as Error).message}`, true);
  }
  return { status: res.status, body: (await res.json().catch(() => ({}))) as T };
}

interface MidtransStatusBody {
  status_code?: string;
  transaction_status?: string;
  fraud_status?: string;
  order_id?: string;
  transaction_id?: string;
  gross_amount?: string;
  settlement_time?: string;
  payment_type?: string;
  signature_key?: string;
}

function normalise(body: MidtransStatusBody): GatewayStatus {
  const status = mapMidtransStatus(body.transaction_status ?? "pending", body.fraud_status);
  return {
    status,
    orderId: body.order_id ?? null,
    externalId: body.transaction_id ?? null,
    amount: body.gross_amount ? Math.round(Number(body.gross_amount)) : null,
    paidAt: status === "SUCCEEDED" ? (parseMidtransTime(body.settlement_time) ?? new Date()) : null,
    feeAmount: null, // Midtrans reports MDR in settlement reports, not notifications
    channel: body.payment_type ?? null,
  };
}

export const midtransGateway: PaymentGateway = {
  provider: "MIDTRANS",

  async createCharge(input: CreateChargeInput): Promise<ChargeResult> {
    const { status, body } = await call<{ token?: string; redirect_url?: string; error_messages?: string[] }>(
      `${SNAP_URL()}/snap/v1/transactions`,
      {
        method: "POST",
        body: JSON.stringify({
          transaction_details: { order_id: input.orderId, gross_amount: input.amount },
          item_details: [{ id: input.invoiceNumber.slice(0, 50), price: input.amount, quantity: 1, name: input.description.slice(0, 50) }],
          customer_details: {
            first_name: input.customer.name.slice(0, 50),
            email: input.customer.email ?? undefined,
            phone: input.customer.phone,
          },
          enabled_payments: ENABLED_PAYMENTS[input.method],
          credit_card: { secure: true },
          expiry: { unit: "minutes", duration: input.expiryMinutes },
          callbacks: { finish: input.returnUrl },
        }),
      },
    );

    if (status >= 300 || !body.redirect_url) {
      throw new GatewayError(`Midtrans ${status}: ${body.error_messages?.join("; ") ?? "no redirect_url"}`, status >= 500);
    }
    return {
      externalId: null, // transaction_id arrives with the first notification
      redirectUrl: body.redirect_url,
      expiresAt: new Date(Date.now() + input.expiryMinutes * 60_000),
      raw: { token: body.token },
    };
  },

  async parseNotification({ rawBody }): Promise<GatewayNotification> {
    let body: MidtransStatusBody;
    try {
      body = JSON.parse(rawBody) as MidtransStatusBody;
    } catch {
      throw new GatewayError("Invalid JSON", false);
    }

    const expected = midtransSignature(body.order_id ?? "", body.status_code ?? "", body.gross_amount ?? "", env.MIDTRANS_SERVER_KEY ?? "");
    const signatureValid = Boolean(body.signature_key) && safeEqual(body.signature_key!, expected);

    return {
      ...normalise(body),
      signatureValid,
      eventKey: `${body.transaction_id ?? body.order_id}:${body.transaction_status}:${body.status_code}`,
      raw: body,
    };
  },

  async fetchStatus({ orderId }): Promise<GatewayStatus | null> {
    const { status, body } = await call<MidtransStatusBody>(`${API_URL()}/v2/${encodeURIComponent(orderId)}/status`, {
      method: "GET",
    });
    if (status === 404 || body.status_code === "404") return null;
    if (status >= 300) throw new GatewayError(`Midtrans status ${status}`, status >= 500);
    return normalise(body);
  },
};
