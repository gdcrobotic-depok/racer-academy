import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { env } from "@/lib/env";

/** Constant-time string comparison. */
export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

function sign(data: string): string {
  return createHmac("sha256", env.APP_SECRET).update(data).digest("base64url");
}

/**
 * Short-lived signed token (HMAC-SHA256). `purpose` is bound into the token so one
 * kind of token can never be replayed as another.
 */
export function signToken<T extends object>(purpose: string, payload: T, ttlSeconds: number): string {
  const body = Buffer.from(
    JSON.stringify({ ...payload, p: purpose, exp: Math.floor(Date.now() / 1000) + ttlSeconds }),
  ).toString("base64url");
  return `${body}.${sign(body)}`;
}

export function verifyToken<T extends object>(purpose: string, token: string): T | null {
  const [body, signature] = token.split(".");
  if (!body || !signature || !safeEqual(signature, sign(body))) return null;

  try {
    const data = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as T & { p: string; exp: number };
    if (data.p !== purpose || data.exp < Math.floor(Date.now() / 1000)) return null;
    return data;
  } catch {
    return null;
  }
}
