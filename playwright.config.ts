import { defineConfig, devices } from "@playwright/test";
import { appEnv, E2E_BASE_URL, E2E_PORT, resolveSupabaseEnv } from "./tests/e2e/support/supabase-env";

/**
 * End-to-end tests: the real app (next dev) against the Supabase local stack.
 *   npx supabase start && npm run test:e2e
 * Specs share one seeded database, so they run serially.
 */
const supabase = resolveSupabaseEnv();
const CI = Boolean(process.env.CI);

export default defineConfig({
  testDir: "tests/e2e",
  testMatch: /.*\.spec\.ts/,
  globalSetup: "./tests/e2e/global-setup.ts",
  fullyParallel: false,
  workers: 1,
  retries: CI ? 1 : 0,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  forbidOnly: CI,
  reporter: CI ? [["github"], ["html", { open: "never" }]] : [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: E2E_BASE_URL,
    locale: "id-ID",
    timezoneId: "Asia/Jakarta",
    trace: "on-first-retry",
    screenshot: "only-on-failure",
    video: "retain-on-failure",
    // First compile of a route in `next dev` can be slow.
    navigationTimeout: 60_000,
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    // Parents mostly use phones: run the public flows on a mobile viewport too.
    { name: "mobile", use: { ...devices["Pixel 7"] }, testMatch: /(lead-trial|pay-invoice)\.spec\.ts/ },
  ],
  webServer: {
    command: `npx next dev --port ${E2E_PORT}`,
    url: E2E_BASE_URL,
    reuseExistingServer: !CI,
    timeout: 240_000,
    stdout: "pipe",
    env: { ...process.env, ...appEnv(supabase) } as Record<string, string>,
  },
});
