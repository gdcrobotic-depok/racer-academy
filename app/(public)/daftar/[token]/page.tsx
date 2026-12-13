import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CheckCircle2, Clock, FileDown, Hourglass, Landmark, XCircle } from "lucide-react";
import { prisma } from "@/lib/db/prisma";
import { env } from "@/lib/env";
import { PAYABLE_INVOICE_STATUSES, type InvoiceStatusValue } from "@/lib/constants/billing";
import { DAY_SHORT_ID, scheduleSummary } from "@/lib/constants/operations";
import { REGISTRATION_STATUS_LABEL, REGISTRATION_STATUS_VARIANT } from "@/lib/constants/registration";
import { outstandingOf } from "@/lib/services/billing/invoice-math";
import { getPublicRegistration, getTransferAccount } from "@/lib/services/registration/registration.service";
import { dateKeyInZone, formatDate, formatDateTime } from "@/lib/utils/dates";
import { formatIDR, toRupiah } from "@/lib/utils/money";
import { PayInvoice } from "@/components/billing/pay-invoice";
import { TransferProofForm } from "@/components/registration/transfer-proof-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Pendaftaran kelas", robots: { index: false, follow: false } };

/** Public registration status + payment page. The 256-bit token in the URL is the credential. */
export default async function RegistrationStatusPage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ status?: string }>;
}) {
  const { token } = await params;
  const { status: returnStatus } = await searchParams;
  if (!/^[a-f0-9]{64}$/.test(token)) notFound();

  const [reg, account] = await Promise.all([getPublicRegistration(prisma, token), getTransferAccount(prisma)]);
  if (!reg) notFound();

  const tz = reg.branch.timezone;
  const inv = reg.invoice;
  const balance = outstandingOf(inv);
  const payable =
    reg.status !== "CANCELLED" && PAYABLE_INVOICE_STATUSES.includes(inv.status as InvoiceStatusValue) && balance > 0;
  const lastProof = reg.proofs[0];
  // The mock gateway lets anyone mark a bill paid — never offer it on a deployed server.
  const onlineEnabled = env.PAYMENT_PROVIDER !== "mock" || env.NODE_ENV !== "production";
  const schedule = scheduleSummary(reg.batch.schedules, DAY_SHORT_ID);

  return (
    <div className="mx-auto grid max-w-xl gap-6 px-4 py-10">
      <Card>
        <CardHeader>
          <div className="flex items-start justify-between gap-3">
            <CardTitle className="text-xl">Pendaftaran {reg.childName}</CardTitle>
            <Badge variant={REGISTRATION_STATUS_VARIANT[reg.status]}>{REGISTRATION_STATUS_LABEL[reg.status]}</Badge>
          </div>
          <CardDescription>
            RACER {reg.branch.name} · orang tua {reg.parentName}
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 text-sm">
          <dl className="grid grid-cols-[8rem_1fr] gap-x-3 gap-y-1.5">
            <dt className="text-muted-foreground">Kelas</dt>
            <dd>
              {reg.batch.course.name} — {reg.batch.name}
            </dd>
            {schedule ? (
              <>
                <dt className="text-muted-foreground">Jadwal</dt>
                <dd>{schedule}</dd>
              </>
            ) : null}
            <dt className="text-muted-foreground">Mulai</dt>
            <dd>{formatDate(reg.enrollment.startDate, "UTC")}</dd>
            <dt className="text-muted-foreground">Paket</dt>
            <dd>{reg.plan.name}</dd>
            <dt className="text-muted-foreground">No. siswa</dt>
            <dd>{reg.student.studentCode}</dd>
          </dl>
          <ul className="divide-y rounded-lg border">
            {inv.items.map((item, i) => (
              <li key={i} className="flex justify-between gap-3 p-3">
                <span>{item.description}</span>
                <span className="shrink-0 tabular-nums">{formatIDR(toRupiah(item.amount))}</span>
              </li>
            ))}
          </ul>
          <div className="grid gap-1">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Total ({inv.number})</span>
              <span className="tabular-nums">{formatIDR(toRupiah(inv.total))}</span>
            </div>
            <div className="flex justify-between text-base font-semibold">
              <span>Sisa tagihan</span>
              <span className="tabular-nums">{formatIDR(balance)}</span>
            </div>
            {payable ? <p className="text-muted-foreground">Mohon dibayar sebelum {formatDate(inv.dueDate, "UTC")}.</p> : null}
          </div>
          <Button asChild variant="outline" size="sm" className="justify-self-start">
            <a href={`/api/pay/${inv.publicToken}/pdf`} target="_blank" rel="noopener noreferrer">
              <FileDown /> {inv.status === "PAID" ? "Unduh kuitansi" : "Unduh invoice"} (PDF)
            </a>
          </Button>
        </CardContent>
      </Card>

      {reg.status === "PAID" ? (
        <Card className="border-success/40">
          <CardContent className="flex items-start gap-3 text-sm">
            <CheckCircle2 className="size-6 shrink-0 text-success" />
            <span>
              Terima kasih! Pembayaran sudah kami terima{inv.paidAt ? ` pada ${formatDate(inv.paidAt, tz)}` : ""}. {reg.childName}{" "}
              resmi terdaftar. Admin RACER akan menghubungi Anda lewat WhatsApp untuk info kelas pertama.
            </span>
          </CardContent>
        </Card>
      ) : reg.status === "CANCELLED" ? (
        <Card className="border-destructive/40">
          <CardContent className="flex items-start gap-3 text-sm">
            <XCircle className="size-6 shrink-0 text-destructive" />
            Pendaftaran ini sudah dibatalkan. Hubungi admin RACER bila ada pertanyaan.
          </CardContent>
        </Card>
      ) : reg.status === "WAITING_VERIFICATION" ? (
        <Card className="border-info/40">
          <CardContent className="flex items-start gap-3 text-sm">
            <Clock className="size-6 shrink-0 text-info" />
            <span>
              Bukti transfer {lastProof ? `dari ${lastProof.bankName} a.n. ${lastProof.payerName} ` : ""}sudah kami terima
              {lastProof ? ` (${formatDateTime(lastProof.createdAt, tz)})` : ""} dan sedang diverifikasi admin. Halaman ini akan
              menampilkan &ldquo;Lunas&rdquo; setelah diverifikasi.
            </span>
          </CardContent>
        </Card>
      ) : payable ? (
        <>
          {returnStatus === "return" ? (
            <Card className="border-info/40">
              <CardContent className="flex items-start gap-3 text-sm">
                <Hourglass className="mt-0.5 size-5 shrink-0 text-info" />
                Kami sedang menunggu konfirmasi dari penyedia pembayaran. Halaman ini akan menampilkan &ldquo;Lunas&rdquo; setelah
                pembayaran diterima — biasanya dalam beberapa menit. Muat ulang halaman untuk memeriksa.
              </CardContent>
            </Card>
          ) : null}
          {lastProof?.status === "REJECTED" ? (
            <Card className="border-destructive/40">
              <CardContent className="flex items-start gap-3 text-sm">
                <XCircle className="size-5 shrink-0 text-destructive" />
                <span>
                  Bukti transfer sebelumnya ditolak: {lastProof.rejectReason}. Silakan unggah ulang atau bayar online.
                </span>
              </CardContent>
            </Card>
          ) : null}

          {onlineEnabled ? (
            <PayInvoice token={inv.publicToken} amount={balance} returnPath={`/daftar/${token}`} title="Opsi 1 — Bayar online" />
          ) : null}

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Landmark className="size-5 text-primary" /> {onlineEnabled ? "Opsi 2 — " : ""}Transfer bank manual
              </CardTitle>
              <CardDescription>Transfer sesuai nominal, lalu unggah bukti transfer. Admin akan memverifikasi.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-5 text-sm">
              {account ? (
                <>
                  <dl className="grid grid-cols-[9rem_1fr] gap-x-3 gap-y-1.5 rounded-lg bg-muted/60 p-4">
                    <dt className="text-muted-foreground">Bank</dt>
                    <dd className="font-medium">{account.bankName}</dd>
                    <dt className="text-muted-foreground">Nomor rekening</dt>
                    <dd className="font-mono text-base font-semibold">{account.accountNumber}</dd>
                    <dt className="text-muted-foreground">Atas nama</dt>
                    <dd className="font-medium">{account.accountName}</dd>
                    <dt className="text-muted-foreground">Nominal</dt>
                    <dd className="font-semibold tabular-nums">{formatIDR(balance)}</dd>
                  </dl>
                  <TransferProofForm token={token} amount={balance} today={dateKeyInZone(new Date(), tz)} />
                </>
              ) : (
                <p className="text-muted-foreground">
                  Info rekening belum tersedia. {onlineEnabled ? "Silakan bayar online, atau h" : "H"}ubungi admin RACER lewat WhatsApp
                  untuk info pembayaran.
                </p>
              )}
            </CardContent>
          </Card>
        </>
      ) : (
        <p className="text-center text-sm text-muted-foreground">Tagihan ini tidak dapat dibayar online. Hubungi admin cabang RACER.</p>
      )}

      <p className="text-center text-xs text-muted-foreground">Simpan tautan halaman ini untuk melihat status pendaftaran.</p>
    </div>
  );
}
