import "server-only";
import { env } from "@/lib/env";
import type { GatewayMethodValue } from "@/lib/constants/billing";
import { safeEqual } from "@/lib/utils/crypto";
import { mapXenditInvoiceStatus } from "./status-map";
import {
  GatewayError,
  type ChargeResult,
  type CreateChargeInput,
  type GatewayNotification,
  type GatewayStatus,
  type PaymentGateway,
} from "./types";

/** Xendit Invoices API: hosted payment page for QRIS, VA, e-wallets and cards. */

const API = "https://api.xendit.co";

const PAYMENT_METHODS: Record<GatewayMethodValue, string[]> = {
  QRIS: ["QRIS"],
  VIRTUAL_ACCOUNT: ["BCA", "BNI", "BRI", "MANDIRI", "PERMATA", "BSI"],
  E_WALLET: ["OVO", "DANA", "SHOPEEPAY", "LINKAJA"],
  CREDIT_CARD: ["CREDIT_CARD"],
};

interface XenditInvoice {
  id?: string;
  external_id?: string;
  status?: string;
  amount?: number;
  paid_amount?: number;
  paid_at?: string;
  invoice_url?: string;
  expiry_date?: string;
  payment_method?: string;
  payment_channel?: string;
  fees_paid_amount?: number;
  message?: string;
  error_code?: string;
}

async function call<T>(path: string, init: RequestInit): Promise<{ status: number; body: T }> {
  let res: Response;
  try {
    res = await fetch(`${API}${path}`, {
      ...init,
      headers: {
        Authorization: `Basic ${Buffer.from(`${env.XENDIT_SECRET_KEY}:`).toString("base64")}`,
        "Content-Type": "application/json",
        ...init.headers,
      },
      signal: AbortSignal.timeout(15_000),
    });
  } catch (error) {
    throw new GatewayError(`Xendit unreachable: ${(error as Error).message}`, true);
  }
  return { status: res.status, body: (await res.json().catch(() => ({}))) as T };
}

function normalise(inv: XenditInvoice): GatewayStatus {
  const status = mapXenditInvoiceStatus(inv.status ?? "PENDING");
  return {
    status,
    orderId: inv.external_id ?? null,
    externalId: inv.id ?? null,
    amount: Math.round(inv.paid_amount ?? inv.amount ?? 0) || null,
    paidAt: status === "SUCCEEDED" ? (inv.paid_at ? new Date(inv.paid_at) : new Date()) : null,
    feeAmount: inv.fees_paid_amount !== undefined ? Math.round(inv.fees_paid_amount) : null,
    channel: inv.payment_channel ?? inv.payment_method ?? null,
  };
}

export const xenditGateway: PaymentGateway = {
  provider: "XENDIT",

  async createCharge(input: CreateChargeInput): Promise<ChargeResult> {
    const { status, body } = await call<XenditInvoice>("/v2/invoices", {
      method: "POST",
      headers: { "Idempotency-key": input.orderId },
      body: JSON.stringify({
        external_id: input.orderId,
        amount: input.amount,
        currency: "IDR",
        description: input.description,
        invoice_duration: input.expiryMinutes * 60,
        customer: {
          given_names: input.customer.name,
          email: input.customer.email ?? undefined,
          mobile_number: input.customer.phone,
        },
        payment_methods: PAYMENT_METHODS[input.method],
        success_redirect_url: input.returnUrl,
        failure_redirect_url: input.returnUrl,
      }),
    });

    if (status >= 300 || !body.invoice_url) {
      throw new GatewayError(`Xendit ${status}: ${body.message ?? body.error_code ?? "no invoice_url"}`, status >= 500);
    }
    return {
      externalId: body.id ?? null,
      redirectUrl: body.invoice_url,
      expiresAt: body.expiry_date ? new Date(body.expiry_date) : new Date(Date.now() + input.expiryMinutes * 60_000),
      raw: { id: body.id, status: body.status },
    };
  },

  async parseNotification({ headers, rawBody }): Promise<GatewayNotification> {
    const token = headers.get("x-callback-token") ?? "";
    const signatureValid = Boolean(env.XENDIT_CALLBACK_TOKEN) && safeEqual(token, env.XENDIT_CALLBACK_TOKEN!);

    let body: XenditInvoice;
    try {
      body = JSON.parse(rawBody) as XenditInvoice;
    } catch {
      throw new GatewayError("Invalid JSON", false);
    }
    return { ...normalise(body), signatureValid, eventKey: `${body.id}:${body.status}`, raw: body };
  },

  async fetchStatus({ orderId, externalId }): Promise<GatewayStatus | null> {
    if (externalId) {
      const { status, body } = await call<XenditInvoice>(`/v2/invoices/${encodeURIComponent(externalId)}`, { method: "GET" });
      if (status === 404) return null;
      if (status >= 300) throw new GatewayError(`Xendit status ${status}`, status >= 500);
      return normalise(body);
    }
    const { status, body } = await call<XenditInvoice[]>(`/v2/invoices?external_id=${encodeURIComponent(orderId)}`, { method: "GET" });
    if (status >= 300) throw new GatewayError(`Xendit status ${status}`, status >= 500);
    return Array.isArray(body) && body[0] ? normalise(body[0]) : null;
  },
};
