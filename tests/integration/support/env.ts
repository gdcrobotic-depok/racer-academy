import { afterAll } from "vitest";
import { assertSafeTestDatabase, testDatabaseUrl } from "./test-db";

/**
 * Runs in each worker before the test file is imported, so lib/env.ts validates
 * against these values. External services are never contacted: messages are logged
 * and payments use the mock gateway.
 */
const url = testDatabaseUrl();
assertSafeTestDatabase(url);

Object.assign(process.env, {
  DATABASE_URL: url,
  DIRECT_URL: url,
  APP_URL: "http://localhost:3000",
  APP_SECRET: "integration-test-secret-0123456789abcdef",
  CRON_SECRET: "integration-test-cron-0123456789abcdef",
  NEXT_PUBLIC_SUPABASE_URL: "http://localhost:54321",
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "test-anon-key",
  NOTIFICATION_DRIVER: "log",
  PAYMENT_PROVIDER: "mock",
});

afterAll(async () => {
  const { prisma } = await import("@/lib/db/prisma");
  await prisma.$disconnect();
});
