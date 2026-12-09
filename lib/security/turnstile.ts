import "server-only";
import { env } from "@/lib/env";
import { AppError } from "@/lib/utils/errors";

/**
 * Verifies a Cloudflare Turnstile token. Without a secret key (local dev) the check
 * is skipped; env.ts makes the secret mandatory in production.
 */
export async function assertHuman(token: string | undefined, ip: string): Promise<void> {
  if (!env.TURNSTILE_SECRET_KEY) return;

  if (!token) throw new AppError("VALIDATION", "Verifikasi keamanan belum selesai. Silakan coba lagi.");

  const body = new URLSearchParams({ secret: env.TURNSTILE_SECRET_KEY, response: token });
  if (ip !== "unknown") body.set("remoteip", ip);

  const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
    method: "POST",
    body,
    signal: AbortSignal.timeout(5_000),
  });
  const data = (await res.json()) as { success: boolean };

  if (!data.success) throw new AppError("VALIDATION", "Verifikasi keamanan gagal. Muat ulang halaman dan coba lagi.");
}
