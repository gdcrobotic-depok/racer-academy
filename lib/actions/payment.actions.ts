"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { env } from "@/lib/env";
import { scheduleLedgerSync } from "@/lib/services/accounting/ledger-sync.service";
import { processGatewayNotification, startGatewayCheckout } from "@/lib/services/billing/payment.service";
import { buildMockNotification } from "@/lib/services/payments/mock.adapter";
import { runAction, type ActionResult } from "@/lib/utils/action-result";
import { AppError, Errors } from "@/lib/utils/errors";
import { toRupiah } from "@/lib/utils/money";
import { enforceRateLimit } from "@/lib/utils/rate-limit";
import { getClientIp } from "@/lib/utils/request";
import { publicCheckoutSchema } from "@/lib/validations/billing";

/**
 * Public checkout from /pay/[token]. The 256-bit invoice token is the credential
 * (same link we WhatsApp to parents); actions are rate-limited per IP.
 */
export async function startPublicCheckoutAction(input: unknown): Promise<ActionResult<{ redirectUrl: string }>> {
  return runAction(async () => {
    const ip = await getClientIp();
    await enforceRateLimit(`checkout:ip:${ip}`, 15, 600);
    const data = publicCheckoutSchema.parse(input);

    const invoice = await prisma.invoice.findUnique({ where: { publicToken: data.token }, select: { id: true, status: true } });
    if (!invoice || invoice.status === "DRAFT") throw new AppError("NOT_FOUND", "Tagihan tidak ditemukan.");

    const { redirectUrl } = await startGatewayCheckout({
      invoiceId: invoice.id,
      method: data.method,
      returnUrl: `${env.APP_URL}${data.returnPath ?? `/pay/${data.token}`}?status=return`,
    });
    if (!redirectUrl) throw new AppError("CONFLICT", "Gateway pembayaran tidak mengembalikan tautan. Coba lagi.");
    return { redirectUrl };
  });
}

const mockSchema = z.object({
  orderId: z.string().min(5).max(50),
  outcome: z.enum(["SUCCEEDED", "FAILED", "EXPIRED"]),
});

/** Dev-only: simulates the gateway webhook through the real processing path. */
export async function completeMockPaymentAction(input: unknown) {
  if (env.PAYMENT_PROVIDER !== "mock" || env.APP_ENV === "production") throw Errors.forbidden();
  const data = mockSchema.parse(input);

  const payment = await prisma.payment.findUnique({
    where: { orderId: data.orderId },
    select: { amount: true, invoice: { select: { publicToken: true } } },
  });
  if (!payment) throw Errors.notFound("Payment");

  const body = buildMockNotification(data.orderId, data.outcome, toRupiah(payment.amount));
  await processGatewayNotification("MOCK", new Headers(), JSON.stringify(body));
  scheduleLedgerSync();
  redirect(`/pay/${payment.invoice.publicToken}?status=return`);
}
