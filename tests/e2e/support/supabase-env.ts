import { execSync } from "node:child_process";

export const E2E_PORT = Number(process.env.E2E_PORT ?? 3100);
export const E2E_BASE_URL = `http://localhost:${E2E_PORT}`;
export const E2E_APP_SECRET = "e2e-app-secret-0123456789abcdef0123456789";

export interface SupabaseLocal {
  apiUrl: string;
  anonKey: string;
  serviceRoleKey: string;
  dbUrl: string;
}

/**
 * Credentials of the local Supabase stack. Taken from E2E_* env vars (or the
 * `supabase status -o env` names API_URL / ANON_KEY / SERVICE_ROLE_KEY / DB_URL),
 * otherwise read once from `npx supabase status`. The result is exported to
 * process.env so Playwright workers inherit it without re-running the CLI.
 */
export function resolveSupabaseEnv(): SupabaseLocal {
  let env: Partial<SupabaseLocal> = {
    apiUrl: process.env.E2E_SUPABASE_URL ?? process.env.API_URL,
    anonKey: process.env.E2E_SUPABASE_ANON_KEY ?? process.env.ANON_KEY,
    serviceRoleKey: process.env.E2E_SUPABASE_SERVICE_ROLE_KEY ?? process.env.SERVICE_ROLE_KEY,
    dbUrl: process.env.E2E_DATABASE_URL ?? process.env.DB_URL,
  };

  if (!env.apiUrl || !env.anonKey || !env.serviceRoleKey || !env.dbUrl) {
    let out: string;
    try {
      out = execSync("npx supabase status -o json", { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    } catch {
      throw new Error("Supabase local stack is not running. Start it with `npx supabase start`, then re-run the E2E tests.");
    }
    const json = JSON.parse(out.slice(out.indexOf("{"))) as Record<string, string>;
    env = { apiUrl: json.API_URL, anonKey: json.ANON_KEY, serviceRoleKey: json.SERVICE_ROLE_KEY, dbUrl: json.DB_URL };
  }

  const resolved = env as SupabaseLocal;
  assertLocalDatabase(resolved.dbUrl);
  Object.assign(process.env, {
    E2E_SUPABASE_URL: resolved.apiUrl,
    E2E_SUPABASE_ANON_KEY: resolved.anonKey,
    E2E_SUPABASE_SERVICE_ROLE_KEY: resolved.serviceRoleKey,
    E2E_DATABASE_URL: resolved.dbUrl,
  });
  return resolved;
}

/** E2E resets the public schema — never let it point at a real project. */
export function assertLocalDatabase(url: string) {
  const host = new URL(url).hostname;
  if (!["127.0.0.1", "localhost", "::1"].includes(host) && process.env.E2E_ALLOW_REMOTE_DB !== "1") {
    throw new Error(`Refusing to run E2E tests against ${host}: they reset the database. Use the local Supabase stack.`);
  }
}

/** Environment for the Next.js dev server under test. */
export function appEnv(sb: SupabaseLocal): Record<string, string> {
  return {
    DATABASE_URL: sb.dbUrl,
    DIRECT_URL: sb.dbUrl,
    NEXT_PUBLIC_SUPABASE_URL: sb.apiUrl,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: sb.anonKey,
    SUPABASE_SERVICE_ROLE_KEY: sb.serviceRoleKey,
    APP_URL: E2E_BASE_URL,
    APP_SECRET: E2E_APP_SECRET,
    CRON_SECRET: "e2e-cron-secret-0123456789abcdef0123456789",
    NOTIFICATION_DRIVER: "log",
    PAYMENT_PROVIDER: "mock",
    // Unset on purpose: no Turnstile, in-memory rate limits (dev server only).
    NEXT_PUBLIC_TURNSTILE_SITE_KEY: "",
    TURNSTILE_SECRET_KEY: "",
  };
}
