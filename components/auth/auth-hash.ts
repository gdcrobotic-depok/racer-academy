/**
 * Supabase's default email links end with the session (or an error) in the URL
 * fragment: #access_token=…&refresh_token=…&type=invite  or  #error=…&error_description=…
 * Client-safe helpers shared by the root redirect and /auth/finish.
 */

export interface AuthHash {
  accessToken: string | null;
  refreshToken: string | null;
  type: string | null;
  error: string | null;
}

export function parseAuthHash(hash: string): AuthHash | null {
  if (!hash || hash.length < 2) return null;
  const p = new URLSearchParams(hash.replace(/^#/, ""));
  const accessToken = p.get("access_token");
  const error = p.get("error_description") ?? p.get("error");
  if (!accessToken && !error) return null;
  return { accessToken, refreshToken: p.get("refresh_token"), type: p.get("type"), error };
}

/** Invites and recoveries continue to "set your password"; other links to the app. */
export function landingFor(type: string | null, requested?: string | null): string {
  if (requested && requested.startsWith("/") && !requested.startsWith("//") && requested !== "/login") return requested;
  return type === "invite" || type === "recovery" ? "/account/password" : "/dashboard";
}
