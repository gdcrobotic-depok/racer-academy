import "server-only";
import { createClient } from "@supabase/supabase-js";
import { env } from "@/lib/env";
import { AppError } from "@/lib/utils/errors";

/** Service-role client for Auth admin tasks (invites). Bypasses RLS — server only. */
export function createSupabaseAdminClient() {
  if (!env.SUPABASE_SERVICE_ROLE_KEY) {
    throw new AppError("INTERNAL", "Portal invites are not configured (SUPABASE_SERVICE_ROLE_KEY missing).");
  }
  return createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}
