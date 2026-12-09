import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CheckCircle2, FileDown, Hourglass } from "lucide-react";
import { prisma } from "@/lib/db/prisma";
import { PAYABLE_INVOICE_STATUSES, type InvoiceStatusValue } from "@/lib/constants/billing";
import { loadInvoiceDocument } from "@/lib/services/billing/invoice.service";
import { outstandingOf } from "@/lib/services/billing/invoice-math";
import { formatDate } from "@/lib/utils/dates";
import { formatIDR, toRupiah } from "@/lib/utils/money";
import { InvoiceStatusBadge } from "@/components/billing/invoice-status-badge";
import { PayInvoice } from "@/components/billing/pay-invoice";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Pembayaran tagihan", robots: { index: false, follow: false } };

/** Public pay page — the 256-bit invoice token in the WhatsApp/email link is the credential. */
export default async function PayPage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ status?: string }>;
}) {
  const { token } = await params;
  const { status: returnStatus } = await searchParams;
  if (!/^[a-f0-9]{64}$/.test(token)) notFound();

  const doc = await loadInvoiceDocument(prisma, { publicToken: token });
  if (!doc || doc.status === "DRAFT") notFound();

  const total = toRupiah(doc.total);
  const balance = outstandingOf(doc);
  const payable = PAYABLE_INVOICE_STATUSES.includes(doc.status as InvoiceStatusValue) && balance > 0;

  return (
    <div className="mx-auto grid max-w-xl gap-6 px-4 py-10">
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between gap-3">
            <CardTitle className="text-xl">{doc.number}</CardTitle>
            <InvoiceStatusBadge status={doc.status as InvoiceStatusValue} locale="id" />
          </div>
          <CardDescription>
            RACER {doc.branch.name} · untuk {doc.guardian.fullName}
            {doc.student ? ` · ${doc.student.fullName}` : ""}
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 text-sm">
          <ul className="divide-y rounded-lg border">
            {doc.items.map((item, i) => (
              <li key={i} className="flex justify-between gap-3 p-3">
                <span>{item.description}</span>
                <span className="shrink-0 tabular-nums">{formatIDR(toRupiah(item.amount))}</span>
              </li>
            ))}
          </ul>
          <div className="grid gap-1">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Total</span>
              <span className="tabular-nums">{formatIDR(total)}</span>
            </div>
            <div className="flex justify-between text-base font-semibold">
              <span>Sisa tagihan</span>
              <span className="tabular-nums">{formatIDR(balance)}</span>
            </div>
            <p className="text-muted-foreground">Jatuh tempo {formatDate(doc.dueDate, "UTC")}</p>
          </div>
          <Button asChild variant="outline" size="sm" className="justify-self-start">
            <a href={`/api/pay/${token}/pdf`} target="_blank" rel="noopener noreferrer">
              <FileDown /> {doc.status === "PAID" ? "Unduh kuitansi" : "Unduh invoice"} (PDF)
            </a>
          </Button>
        </CardContent>
      </Card>

      {doc.status === "PAID" ? (
        <Card className="border-success/40">
          <CardContent className="flex items-center gap-3 text-sm">
            <CheckCircle2 className="size-6 text-success" />
            Terima kasih! Tagihan ini sudah lunas{doc.paidAt ? ` pada ${formatDate(doc.paidAt, doc.branch.timezone)}` : ""}.
          </CardContent>
        </Card>
      ) : payable ? (
        <>
          {returnStatus === "return" ? (
            <Card className="border-info/40">
              <CardContent className="flex items-start gap-3 text-sm">
                <Hourglass className="mt-0.5 size-5 text-info" />
                Kami sedang menunggu konfirmasi dari penyedia pembayaran. Halaman ini akan menampilkan &ldquo;Lunas&rdquo; setelah
                pembayaran diterima — biasanya dalam beberapa menit. Muat ulang halaman untuk memeriksa.
              </CardContent>
            </Card>
          ) : null}
          <PayInvoice token={token} amount={balance} />
        </>
      ) : (
        <p className="text-center text-sm text-muted-foreground">Tagihan ini tidak dapat dibayar online. Hubungi admin cabang RACER.</p>
      )}
    </div>
  );
}
