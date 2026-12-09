import "server-only";
import { env } from "@/lib/env";
import { safeEqual } from "./crypto";

/** Vercel Cron (and any external scheduler) must send `Authorization: Bearer <CRON_SECRET>`. */
export function isAuthorizedCron(request: Request): boolean {
  const header = request.headers.get("authorization") ?? "";
  return safeEqual(header, `Bearer ${env.CRON_SECRET}`);
}
