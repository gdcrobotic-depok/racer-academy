import { notFound } from "next/navigation";
import { prisma } from "@/lib/db/prisma";
import { env } from "@/lib/env";
import { completeMockPaymentAction } from "@/lib/actions/payment.actions";
import { formatIDR, toRupiah } from "@/lib/utils/money";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export const dynamic = "force-dynamic";

/** Development stand-in for the gateway's hosted checkout. 404 unless PAYMENT_PROVIDER=mock. */
export default async function MockCheckoutPage({ params }: { params: Promise<{ orderId: string }> }) {
  if (env.PAYMENT_PROVIDER !== "mock" || env.APP_ENV === "production") notFound();
  const { orderId } = await params;

  const payment = await prisma.payment.findUnique({
    where: { orderId: decodeURIComponent(orderId) },
    select: { orderId: true, amount: true, method: true, status: true, invoice: { select: { number: true } } },
  });
  if (!payment) notFound();

  const outcome = (o: "SUCCEEDED" | "FAILED" | "EXPIRED") => completeMockPaymentAction.bind(null, { orderId: payment.orderId, outcome: o });

  return (
    <div className="mx-auto max-w-md px-4 py-12">
      <Card className="border-dashed">
        <CardHeader>
          <CardTitle>Mock payment gateway</CardTitle>
          <CardDescription>
            Development only. {payment.invoice.number} · {payment.method} · {formatIDR(toRupiah(payment.amount))} · {payment.status}
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-2">
          <form action={outcome("SUCCEEDED")}>
            <Button type="submit" className="w-full">
              Simulate successful payment
            </Button>
          </form>
          <form action={outcome("FAILED")}>
            <Button type="submit" variant="outline" className="w-full">
              Simulate failure
            </Button>
          </form>
          <form action={outcome("EXPIRED")}>
            <Button type="submit" variant="ghost" className="w-full">
              Simulate expiry
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
