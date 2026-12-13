import type { Metadata } from "next";
import { prisma } from "@/lib/db/prisma";
import { getPublicBranches } from "@/lib/services/catalog.service";
import { listRegistrableClasses } from "@/lib/services/registration/registration.service";
import { RegistrationForm } from "@/components/registration/registration-form";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Daftar Kelas" };

export default async function RegistrationPage() {
  const [branches, classes] = await Promise.all([getPublicBranches(prisma), listRegistrableClasses(prisma)]);

  return (
    <div className="mx-auto grid max-w-2xl gap-8 px-4 py-10 sm:py-16">
      <header className="grid gap-2">
        <h1 className="text-3xl font-extrabold tracking-tight">Daftar kelas RACER</h1>
        <p className="text-muted-foreground">
          Isi data, pilih kelas dan paket, lalu bayar online (QRIS, virtual account, e-wallet, kartu kredit) atau transfer bank
          dengan mengunggah bukti transfer.
        </p>
      </header>
      <RegistrationForm
        branches={branches.map((b) => ({ id: b.id, name: b.name, city: b.city }))}
        classes={classes}
      />
    </div>
  );
}
