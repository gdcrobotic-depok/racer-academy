"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Loader2 } from "lucide-react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { BrandLogo } from "@/components/layout/brand-logo";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { landingFor, parseAuthHash } from "./auth-hash";

/**
 * Completes an email link whose session arrived in the URL fragment: stores it as the
 * Supabase auth cookie (setSession validates the token with Supabase Auth first), then
 * continues — invites and password resets go on to "set your password".
 */
export function AuthFinish() {
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const auth = parseAuthHash(window.location.hash);
    const next = landingFor(auth?.type ?? null, new URLSearchParams(window.location.search).get("next"));
    // Don't leave tokens in the address bar or browser history.
    window.history.replaceState(null, "", window.location.pathname + window.location.search);

    if (!auth) {
      setError("This link has no sign-in details. Open the link from your email again.");
      return;
    }
    if (auth.error || !auth.accessToken || !auth.refreshToken) {
      setError(
        /expired|invalid/i.test(auth.error ?? "")
          ? "This link has expired or was already used. Ask the admin to send you a new password link."
          : (auth.error ?? "The link is incomplete."),
      );
      return;
    }

    const expired = "This link has expired or was already used. Ask the admin to send you a new password link.";
    const supabase = createSupabaseBrowserClient();
    supabase.auth
      .setSession({ access_token: auth.accessToken, refresh_token: auth.refreshToken })
      .then(({ error: sessionError }) => {
        if (sessionError) {
          setError(expired);
          return;
        }
        // Full navigation so the server sees the new session cookie.
        window.location.replace(next);
      })
      .catch(() => setError(expired)); // malformed token: setSession throws instead of returning an error
  }, []);

  return (
    <Card className="w-full max-w-sm">
      <CardHeader className="text-center">
        <BrandLogo className="mx-auto mb-2 size-20" priority />
        <CardTitle className="text-xl">{error ? "Link not valid" : "Signing you in…"}</CardTitle>
        {error ? <CardDescription>{error}</CardDescription> : null}
      </CardHeader>
      <CardContent className="grid justify-items-center">
        {error ? (
          <Button asChild variant="outline">
            <Link href="/login">Go to sign in</Link>
          </Button>
        ) : (
          <Loader2 className="size-6 animate-spin text-muted-foreground" aria-label="Loading" />
        )}
      </CardContent>
    </Card>
  );
}
