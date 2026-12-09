"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { clearMustChangePassword, MUST_CHANGE_PASSWORD } from "@/lib/services/people/auth-invite";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { runAction, type ActionResult } from "@/lib/utils/action-result";
import { AppError } from "@/lib/utils/errors";
import { enforceRateLimit } from "@/lib/utils/rate-limit";
import { getClientIp } from "@/lib/utils/request";

const signInSchema = z.object({
  email: z.email("Enter a valid email"),
  password: z.string().min(8, "At least 8 characters").max(200),
  next: z.string().optional(),
});

/** Only same-origin relative paths — prevents open redirects via ?next=. */
function safeNext(next: string | undefined): string {
  return next && next.startsWith("/") && !next.startsWith("//") ? next : "/dashboard";
}

export async function signInAction(input: unknown): Promise<ActionResult> {
  const result = await runAction(async () => {
    const data = signInSchema.parse(input);
    const ip = await getClientIp();
    await enforceRateLimit(`login:ip:${ip}`, 10, 600);
    await enforceRateLimit(`login:email:${data.email.toLowerCase()}`, 5, 600);

    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.auth.signInWithPassword({ email: data.email, password: data.password });
    // Same message for unknown email and wrong password (no account enumeration).
    if (error) throw new AppError("UNAUTHORIZED", "Incorrect email or password.");
    return safeNext(data.next);
  });

  if (result.ok) redirect(result.data);
  return result;
}

const setPasswordSchema = z
  .object({
    password: z.string().min(10, "At least 10 characters").max(200),
    confirm: z.string(),
  })
  .refine((v) => v.password === v.confirm, { path: ["confirm"], message: "Passwords do not match" });

/** Used after accepting a portal invite (and for password changes). Requires a session. */
export async function setPasswordAction(input: unknown): Promise<ActionResult> {
  const result = await runAction(async () => {
    const data = setPasswordSchema.parse(input);
    const supabase = await createSupabaseServerClient();
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) throw new AppError("UNAUTHORIZED", "Your link has expired. Sign in again.");
    await enforceRateLimit(`set-password:${auth.user.id}`, 5, 3600);

    const { error } = await supabase.auth.updateUser({ password: data.password });
    if (error) {
      throw new AppError(
        "VALIDATION",
        /different/i.test(error.message) ? "Choose a password different from the one you were given." : error.message,
      );
    }
    // Lift a "change at first sign-in" requirement, then refresh so the session
    // cookie carries the updated claims and the proxy stops redirecting here.
    if (auth.user.app_metadata?.[MUST_CHANGE_PASSWORD]) {
      await clearMustChangePassword(auth.user.id);
      await supabase.auth.refreshSession();
    }
  });

  if (result.ok) redirect("/dashboard");
  return result;
}

export async function signOutAction() {
  const supabase = await createSupabaseServerClient();
  // "local": end this browser's session only. The default ("global") revokes every
  // session of the user, logging staff out of their other devices and the kiosk too.
  await supabase.auth.signOut({ scope: "local" });
  redirect("/login");
}
