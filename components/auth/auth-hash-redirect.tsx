"use client";

import { useEffect } from "react";
import { landingFor, parseAuthHash } from "./auth-hash";

/**
 * Supabase may land an email link on any page (the Site URL, /login…) with the session in
 * the fragment. Hand it to /auth/finish, which signs the browser in. Renders nothing.
 */
export function AuthHashRedirect() {
  useEffect(() => {
    if (window.location.pathname === "/auth/finish") return;
    const auth = parseAuthHash(window.location.hash);
    if (!auth) return;
    const next = landingFor(auth.type, new URLSearchParams(window.location.search).get("next"));
    window.location.replace(`/auth/finish?next=${encodeURIComponent(next)}${window.location.hash}`);
  }, []);
  return null;
}
