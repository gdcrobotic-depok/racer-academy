import type { EmailOtpType } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { env } from "@/lib/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const ALLOWED_TYPES: EmailOtpType[] = ["invite", "magiclink", "recovery", "signup", "email_change", "email"];

/**
 * Email links (staff / parent invites, password recovery).
 *  - token_hash links (custom template):
 *      {{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=invite&next=/account/password
 *    are verified here on the server.
 *  - Supabase's default templates verify first and redirect here with the session in the
 *    URL fragment (#access_token=…), which only the browser can read → /auth/finish.
 * Redirects use APP_URL: behind nginx the request origin is the internal 127.0.0.1:3000.
 */
export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type") as EmailOtpType | null;
  const next = searchParams.get("next");
  const target = next?.startsWith("/") && !next.startsWith("//") ? next : "/dashboard";

  if (tokenHash && type && ALLOWED_TYPES.includes(type)) {
    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash });
    return NextResponse.redirect(new URL(error ? "/login?error=link" : target, env.APP_URL));
  }

  // No token in the query: the fragment (kept by the browser across redirects) carries it.
  return NextResponse.redirect(new URL(`/auth/finish?next=${encodeURIComponent(target)}`, env.APP_URL));
}
