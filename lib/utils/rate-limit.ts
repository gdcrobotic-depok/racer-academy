import "server-only";
import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";
import { env } from "@/lib/env";
import { Errors } from "./errors";

const hasUpstash = env.RATE_LIMIT_STORE === "upstash" && Boolean(env.UPSTASH_REDIS_REST_URL && env.UPSTASH_REDIS_REST_TOKEN);
const redis = hasUpstash
  ? new Redis({ url: env.UPSTASH_REDIS_REST_URL!, token: env.UPSTASH_REDIS_REST_TOKEN! })
  : null;

const limiters = new Map<string, Ratelimit>();
// Per-process store: dev, or a single-VM deployment that set RATE_LIMIT_STORE=memory.
const memory = new Map<string, { count: number; resetAt: number }>();

/**
 * Throws RATE_LIMITED when `key` exceeds `limit` hits per `windowSeconds`.
 * Keys should be namespaced, e.g. `lead:ip:1.2.3.4`.
 */
export async function enforceRateLimit(key: string, limit: number, windowSeconds: number): Promise<void> {
  if (redis) {
    const id = `${limit}:${windowSeconds}`;
    let limiter = limiters.get(id);
    if (!limiter) {
      limiter = new Ratelimit({
        redis,
        limiter: Ratelimit.slidingWindow(limit, `${windowSeconds} s`),
        prefix: "racer:rl",
      });
      limiters.set(id, limiter);
    }
    const { success } = await limiter.limit(key);
    if (!success) throw Errors.rateLimited();
    return;
  }

  const now = Date.now();
  const entry = memory.get(key);
  if (!entry || entry.resetAt < now) {
    memory.set(key, { count: 1, resetAt: now + windowSeconds * 1000 });
    return;
  }
  entry.count += 1;
  if (entry.count > limit) throw Errors.rateLimited();
}
