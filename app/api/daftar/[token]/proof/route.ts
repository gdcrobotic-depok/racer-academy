import { prisma } from "@/lib/db/prisma";
import { PROOF_MAX_BYTES } from "@/lib/constants/registration";
import { PROOF_TYPES, saveProofFile, sniffProofType } from "@/lib/services/registration/proof-files";
import { addTransferProof, lockRegistrationForProof } from "@/lib/services/registration/registration.service";
import { dateKeyInZone, DEFAULT_TIMEZONE } from "@/lib/utils/dates";
import { AppError } from "@/lib/utils/errors";
import { enforceRateLimit } from "@/lib/utils/rate-limit";
import { getClientIp } from "@/lib/utils/request";
import { registrationTokenSchema, transferProofFieldsSchema } from "@/lib/validations/registration";

export const dynamic = "force-dynamic";

const STATUS: Record<string, number> = { VALIDATION: 422, NOT_FOUND: 404, CONFLICT: 409, RATE_LIMITED: 429 };
const fail = (message: string, status: number) => Response.json({ error: message }, { status });

/** Parent uploads a bank-transfer proof. The 256-bit registration token is the credential. */
export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  try {
    const { token } = await params;
    if (!registrationTokenSchema.safeParse(token).success) return fail("Pendaftaran tidak ditemukan.", 404);

    const ip = await getClientIp();
    await enforceRateLimit(`daftar-proof:ip:${ip}`, 10, 3600);

    let fd: FormData;
    try {
      fd = await req.formData();
    } catch {
      return fail("Upload tidak valid.", 400);
    }
    const fields = transferProofFieldsSchema.safeParse({
      payerName: fd.get("payerName") ?? "",
      bankName: fd.get("bankName") ?? "",
      transferredOn: fd.get("transferredOn") ?? "",
    });
    if (!fields.success) return fail(fields.error.issues[0]?.message ?? "Data belum lengkap.", 422);
    if (fields.data.transferredOn > dateKeyInZone(new Date(), DEFAULT_TIMEZONE)) return fail("Tanggal transfer tidak boleh di masa depan.", 422);

    const file = fd.get("proof");
    if (!(file instanceof File) || file.size === 0) return fail("Pilih file bukti transfer.", 422);
    if (file.size > PROOF_MAX_BYTES) return fail("Ukuran file maksimal 5 MB.", 413);
    const buf = Buffer.from(await file.arrayBuffer());
    const mime = sniffProofType(buf);
    if (!mime || !PROOF_TYPES[mime]) return fail("File harus JPG, PNG, WEBP, atau PDF.", 415);

    // Check the registration before writing the file, then again under the row lock.
    await prisma.$transaction((tx) => lockRegistrationForProof(tx, token));
    const fileName = await saveProofFile(buf, mime);
    await prisma.$transaction(async (tx) => {
      const reg = await lockRegistrationForProof(tx, token);
      await addTransferProof(tx, { registrationId: reg.id, amount: reg.outstanding, ...fields.data, fileName, mimeType: mime });
    });
    return Response.json({ ok: true });
  } catch (error) {
    if (error instanceof AppError) return fail(error.message, STATUS[error.code] ?? 400);
    console.error("[daftar] proof upload failed", error);
    return fail("Gagal menyimpan. Coba lagi.", 500);
  }
}
