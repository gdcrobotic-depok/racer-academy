"use client";

import { useState, useTransition } from "react";
import { KeyRound, Loader2 } from "lucide-react";
import { setPasswordAction } from "@/lib/actions/auth.actions";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

export function SetPasswordForm({ name, required = false }: { name: string; required?: boolean }) {
  const [errors, setErrors] = useState<{ password?: string; confirm?: string; form?: string }>({});
  const [pending, startTransition] = useTransition();

  return (
    <Card className="w-full max-w-sm">
      <CardHeader>
        <KeyRound className="mb-2 size-8 text-primary" />
        <CardTitle className="text-xl">Selamat datang, {name}</CardTitle>
        <CardDescription>
          {required
            ? "Akun Anda memakai kata sandi sementara dari admin. Buat kata sandi Anda sendiri untuk melanjutkan."
            : "Buat kata sandi untuk masuk ke RACER."}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form
          className="grid gap-4"
          action={(formData) =>
            startTransition(async () => {
              const result = await setPasswordAction({
                password: formData.get("password"),
                confirm: formData.get("confirm"),
              });
              if (result && !result.ok) {
                setErrors({
                  password: result.error.fieldErrors?.password?.[0],
                  confirm: result.error.fieldErrors?.confirm?.[0],
                  form: result.error.fieldErrors ? undefined : result.error.message,
                });
              }
            })
          }
        >
          <Field label="Kata sandi baru" htmlFor="password" error={errors.password}>
            <Input id="password" name="password" type="password" autoComplete="new-password" minLength={10} required />
          </Field>
          <Field label="Ulangi kata sandi" htmlFor="confirm" error={errors.confirm}>
            <Input id="confirm" name="confirm" type="password" autoComplete="new-password" required />
          </Field>
          {errors.form ? (
            <p role="alert" className="text-sm text-destructive">
              {errors.form}
            </p>
          ) : null}
          <Button type="submit" disabled={pending}>
            {pending ? <Loader2 className="animate-spin" /> : null} Simpan
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
