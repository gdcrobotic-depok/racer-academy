"use client";

import { useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import { signInAction } from "@/lib/actions/auth.actions";
import { BrandLogo } from "@/components/layout/brand-logo";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

export function LoginForm({ next }: { next?: string }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const onSubmit = (formData: FormData) => {
    setError(null);
    startTransition(async () => {
      const result = await signInAction({
        email: formData.get("email"),
        password: formData.get("password"),
        next,
      });
      // On success the action redirects; we only get here on failure.
      if (result && !result.ok) setError(result.error.message);
    });
  };

  return (
    <Card className="w-full max-w-sm">
      <CardHeader>
        <BrandLogo className="mx-auto mb-2 size-24" priority />
        <CardTitle className="text-center text-xl">RACER back office</CardTitle>
        <CardDescription className="text-center">Sign in with your staff account.</CardDescription>
      </CardHeader>
      <CardContent>
        <form action={onSubmit} className="grid gap-4">
          <Field label="Email" htmlFor="email">
            <Input id="email" name="email" type="email" autoComplete="email" required />
          </Field>
          <Field label="Password" htmlFor="password">
            <Input id="password" name="password" type="password" autoComplete="current-password" required />
          </Field>
          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
          <Button type="submit" disabled={pending}>
            {pending ? <Loader2 className="animate-spin" /> : null}
            Sign in
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
