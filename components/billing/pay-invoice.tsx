"use client";

import { useState, useTransition } from "react";
import { CreditCard, Landmark, Loader2, QrCode, ShieldCheck, Wallet } from "lucide-react";
import { toast } from "sonner";
import { startPublicCheckoutAction } from "@/lib/actions/payment.actions";
import { GATEWAY_METHOD_LABEL, GATEWAY_METHODS, type GatewayMethodValue } from "@/lib/constants/billing";
import { cn } from "@/lib/utils/cn";
import { formatIDR } from "@/lib/utils/money";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

const ICON: Record<GatewayMethodValue, typeof QrCode> = {
  QRIS: QrCode,
  VIRTUAL_ACCOUNT: Landmark,
  E_WALLET: Wallet,
  CREDIT_CARD: CreditCard,
};

export function PayInvoice({
  token,
  amount,
  returnPath,
  title = "Pilih metode pembayaran",
}: {
  token: string;
  amount: number;
  /** Page the gateway returns to (default: this invoice's /pay page). */
  returnPath?: string;
  title?: string;
}) {
  const [method, setMethod] = useState<GatewayMethodValue>("QRIS");
  const [pending, startTransition] = useTransition();

  const pay = () =>
    startTransition(async () => {
      const result = await startPublicCheckoutAction({ token, method, returnPath });
      if (!result.ok) {
        toast.error(result.error.message);
        return;
      }
      window.location.assign(result.data.redirectUrl);
    });

  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-4">
        <div role="radiogroup" aria-label="Metode pembayaran" className="grid gap-2">
          {GATEWAY_METHODS.map((m) => {
            const Icon = ICON[m];
            const active = m === method;
            return (
              <button
                key={m}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => setMethod(m)}
                className={cn(
                  "flex items-center gap-3 rounded-lg border p-3 text-left transition-colors",
                  active ? "border-primary bg-accent ring-2 ring-primary/30" : "hover:bg-muted/60",
                )}
              >
                <Icon className="size-5 shrink-0 text-primary" />
                <span>
                  <span className="block font-medium">{GATEWAY_METHOD_LABEL[m].title}</span>
                  <span className="block text-xs text-muted-foreground">{GATEWAY_METHOD_LABEL[m].hint}</span>
                </span>
              </button>
            );
          })}
        </div>
        <Button size="lg" onClick={pay} disabled={pending}>
          {pending ? <Loader2 className="animate-spin" /> : null} Bayar {formatIDR(amount)}
        </Button>
        <p className="flex items-center justify-center gap-1.5 text-xs text-muted-foreground">
          <ShieldCheck className="size-3.5" /> Diproses aman oleh penyedia pembayaran berlisensi Bank Indonesia
        </p>
      </CardContent>
    </Card>
  );
}
