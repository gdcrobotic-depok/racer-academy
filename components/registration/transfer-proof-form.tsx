"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Upload } from "lucide-react";
import { PROOF_MAX_BYTES } from "@/lib/constants/registration";
import { formatIDR } from "@/lib/utils/money";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

export function TransferProofForm({ token, amount, today }: { token: string; amount: number; today: string }) {
  const router = useRouter();
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const file = fd.get("proof");
    if (!(file instanceof File) || file.size === 0) return setError("Pilih file bukti transfer.");
    if (file.size > PROOF_MAX_BYTES) return setError("Ukuran file maksimal 5 MB.");
    setSending(true);
    setError(null);
    try {
      const res = await fetch(`/api/daftar/${token}/proof`, { method: "POST", body: fd });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (res.ok) {
        router.refresh();
        return;
      }
      setError(json.error ?? "Gagal mengunggah. Coba lagi.");
    } catch {
      setError("Tidak dapat terhubung. Periksa koneksi internet lalu coba lagi.");
    }
    setSending(false);
  }

  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Nama pemilik rekening pengirim" htmlFor="payerName">
          <Input id="payerName" name="payerName" required maxLength={100} autoComplete="name" />
        </Field>
        <Field label="Bank pengirim" htmlFor="bankName">
          <Input id="bankName" name="bankName" required maxLength={50} placeholder="BCA, Mandiri, BRI, …" />
        </Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Tanggal transfer" htmlFor="transferredOn">
          <Input id="transferredOn" name="transferredOn" type="date" required max={today} defaultValue={today} />
        </Field>
        <Field label="Nominal" htmlFor="amount">
          <Input id="amount" value={formatIDR(amount)} readOnly aria-readonly="true" />
        </Field>
      </div>
      <Field label="Bukti transfer" htmlFor="proof" hint="Foto atau screenshot (JPG, PNG, WEBP) atau PDF, maksimal 5 MB.">
        <Input id="proof" name="proof" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" required />
      </Field>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <Button type="submit" disabled={sending} className="justify-self-start">
        {sending ? <Loader2 className="animate-spin" /> : <Upload />}
        {sending ? "Mengunggah…" : "Kirim bukti transfer"}
      </Button>
    </form>
  );
}
