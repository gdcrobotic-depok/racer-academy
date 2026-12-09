import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { signToken } from "@/lib/utils/crypto";

/**
 * The proxy verifies the user on every request and hands the result to the page in
 * this header, so Server Components never call Supabase Auth themselves (they can't
 * write cookies, and a refresh there would rotate tokens the browser never receives).
 * The value is HMAC-signed (APP_SECRET), short-lived, and any copy sent by the
 * browser is dropped, so it can't be forged.
 */
export const VERIFIED_USER_HEADER = "x-racer-verified-user";
export const VERIFIED_USER_PURPOSE = "proxy-user";

/** Route prefixes that need a signed-in user. Role checks happen in layouts and actions. */
const PROTECTED_PREFIXES = [
  "/dashboard",
  "/crm",
  "/students",
  "/classes",
  "/schedule",
  "/inventory",
  "/lms",
  "/billing",
  "/finance",
  "/settings",
  "/teach",
  "/portal",
  "/account",
];

export async function updateSession(request: NextRequest) {
  request.headers.delete(VERIFIED_USER_HEADER);
  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        },
      },
    },
  );

  // Do not put code between createServerClient and getSession(): it refreshes an
  // expiring session, and only here (not in Server Components) can the rotated
  // tokens be written back to the browser.
  const {
    data: { session },
  } = await supabase.auth.getSession();
  // The cookie session is unverified; getClaims(token) checks its signature (ES256,
  // project JWKS, cached) and expiry locally, so this costs ~1 ms instead of an Auth
  // round trip. Deactivated users are still cut off per request by profiles.is_active.
  const { data: verified } = session ? await supabase.auth.getClaims(session.access_token) : { data: null };
  const user = verified?.claims?.sub
    ? { id: verified.claims.sub, email: typeof verified.claims.email === "string" ? verified.claims.email : null }
    : null;

  const { pathname, search } = request.nextUrl;
  const isProtected = PROTECTED_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));

  if (!user && isProtected) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = `?next=${encodeURIComponent(pathname + search)}`;
    return NextResponse.redirect(url);
  }
  if (!user) return response;

  // Admin-set password (new account or reset): choose your own before anything else.
  // app_metadata is only writable with the service role, so the user can't skip this.
  const appMeta = verified?.claims?.app_metadata as Record<string, unknown> | undefined;
  if (appMeta?.must_change_password === true && isProtected && pathname !== "/account/password") {
    const url = request.nextUrl.clone();
    url.pathname = "/account/password";
    url.search = "?required=1";
    const redirect = NextResponse.redirect(url);
    response.cookies.getAll().forEach((cookie) => redirect.cookies.set(cookie));
    return redirect;
  }

  // Forward the verified identity, keeping any refreshed session cookies.
  const forwarded = new Headers(request.headers);
  forwarded.set(VERIFIED_USER_HEADER, signToken(VERIFIED_USER_PURPOSE, { sub: user.id, email: user.email }, 60));
  const next = NextResponse.next({ request: { headers: forwarded } });
  response.cookies.getAll().forEach((cookie) => next.cookies.set(cookie));
  return next;
}
