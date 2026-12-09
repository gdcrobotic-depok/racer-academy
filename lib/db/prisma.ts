import "server-only";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient, type Prisma } from "@/lib/generated/prisma/client";

/**
 * Service connection. Runs as the table owner, so RLS does NOT apply.
 * Use it only for system work (public flows after explicit checks, cron, webhooks,
 * posting rules). User-initiated back-office work goes through withRLS().
 */
function createPrismaClient() {
  const adapter = new PrismaPg({
    connectionString: process.env.DATABASE_URL,
    max: 10,
    // pg's default (10 s) drops connections between page views; each reconnect to
    // the pooler costs a TLS handshake (~70 ms). Keep them warm on a long-lived server.
    idleTimeoutMillis: 300_000,
  });
  return new PrismaClient({
    adapter,
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });
}

const globalForPrisma = globalThis as unknown as { prisma?: ReturnType<typeof createPrismaClient> };

export const prisma = globalForPrisma.prisma ?? createPrismaClient();

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;

/** Anything that can run queries: the root client or an interactive transaction. */
export type Db = Prisma.TransactionClient;
