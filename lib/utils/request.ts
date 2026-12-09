import "server-only";
import { headers } from "next/headers";

/** Best-effort client IP behind Vercel / Cloudflare proxies. */
export async function getClientIp(): Promise<string> {
  const h = await headers();
  return (
    h.get("cf-connecting-ip") ??
    h.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    h.get("x-real-ip") ??
    "unknown"
  );
}
