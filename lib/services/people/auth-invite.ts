import "server-only";
import { prisma } from "@/lib/db/prisma";
import { env } from "@/lib/env";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { AppError } from "@/lib/utils/errors";

/**
 * Returns the auth user for `email`, inviting them first if no account exists.
 * The sign-up trigger creates the profile; the invite link lands on
 * /auth/confirm → /account/password so the person sets a password.
 */
export async function inviteOrFindUser(email: string, fullName: string): Promise<{ userId: string; existing: boolean }> {
  const normalised = email.toLowerCase();
  const existing = await prisma.profile.findUnique({ where: { email: normalised }, select: { id: true } });
  if (existing) return { userId: existing.id, existing: true };

  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.auth.admin.inviteUserByEmail(normalised, {
    data: { full_name: fullName },
    redirectTo: `${env.APP_URL}/auth/confirm?next=/account/password`,
  });
  if (error || !data.user) {
    console.error("[invite]", error);
    throw new AppError("INTERNAL", "The invitation email could not be sent. Try again later.");
  }
  return { userId: data.user.id, existing: false };
}

/**
 * Emails a "set your password" link (Supabase recovery email). Used when an invite link
 * expired or was already opened — inviting an existing user sends nothing.
 * The link lands on /auth/confirm → /auth/finish → /account/password.
 */
export async function sendPasswordSetupLink(userId: string): Promise<{ email: string }> {
  const profile = await prisma.profile.findUnique({ where: { id: userId }, select: { email: true, isActive: true } });
  if (!profile?.email) throw new AppError("VALIDATION", "This user has no email address.");
  if (!profile.isActive) throw new AppError("CONFLICT", "Reactivate the user first.");

  const admin = createSupabaseAdminClient();
  const { error } = await admin.auth.resetPasswordForEmail(profile.email, {
    redirectTo: `${env.APP_URL}/auth/confirm?next=/account/password`,
  });
  if (error) {
    console.error("[password-link]", error.message);
    throw new AppError(
      "CONFLICT",
      /rate|limit|seconds/i.test(error.message)
        ? "Supabase is limiting emails right now. Wait a few minutes and try again."
        : "The email could not be sent. Try again later.",
    );
  }
  return { email: profile.email };
}

/**
 * Supabase Auth app_metadata flag: the proxy sends a signed-in user with this flag to
 * /account/password until they choose their own password. app_metadata can only be
 * written with the service role, so users can't clear it themselves.
 */
export const MUST_CHANGE_PASSWORD = "must_change_password";

/**
 * Creates a confirmed account with a password chosen by the admin (no email needed).
 * The sign-up trigger creates the profile from user_metadata.full_name.
 */
export async function createUserWithPassword(input: {
  email: string;
  fullName: string;
  password: string;
  mustChangePassword: boolean;
}): Promise<{ userId: string }> {
  const email = input.email.toLowerCase();
  const existing = await prisma.profile.findUnique({ where: { email }, select: { id: true } });
  if (existing) {
    throw new AppError("CONFLICT", "An account with this email already exists. Grant roles on it, or use Reset password.", {
      email: ["Already registered"],
    });
  }

  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password: input.password,
    email_confirm: true,
    user_metadata: { full_name: input.fullName },
    app_metadata: { [MUST_CHANGE_PASSWORD]: input.mustChangePassword },
  });
  if (error || !data.user) {
    console.error("[create-user]", error?.message);
    if (/already|registered|exists/i.test(error?.message ?? "")) {
      throw new AppError("CONFLICT", "An account with this email already exists.", { email: ["Already registered"] });
    }
    if (/password/i.test(error?.message ?? "")) {
      throw new AppError("VALIDATION", "Supabase rejected the password. Use a longer or more varied one.", { password: ["Too weak"] });
    }
    throw new AppError("INTERNAL", "The account could not be created. Try again later.");
  }
  return { userId: data.user.id };
}

/** Admin sets a new password (forgotten / locked out). Existing sessions are not ended. */
export async function adminSetPassword(input: { userId: string; password: string; mustChangePassword: boolean }) {
  const profile = await prisma.profile.findUnique({ where: { id: input.userId }, select: { isActive: true } });
  if (!profile) throw new AppError("NOT_FOUND", "User not found.");
  if (!profile.isActive) throw new AppError("CONFLICT", "Reactivate the user first.");

  const admin = createSupabaseAdminClient();
  const { error } = await admin.auth.admin.updateUserById(input.userId, {
    password: input.password,
    app_metadata: { [MUST_CHANGE_PASSWORD]: input.mustChangePassword },
  });
  if (error) {
    console.error("[reset-password]", error.message);
    throw new AppError(
      /password/i.test(error.message) ? "VALIDATION" : "INTERNAL",
      /password/i.test(error.message) ? "Supabase rejected the password. Use a longer or more varied one." : "The password could not be changed. Try again later.",
      /password/i.test(error.message) ? { password: ["Too weak"] } : undefined,
    );
  }
}

/** After the user picked their own password. */
export async function clearMustChangePassword(userId: string) {
  const admin = createSupabaseAdminClient();
  const { error } = await admin.auth.admin.updateUserById(userId, { app_metadata: { [MUST_CHANGE_PASSWORD]: false } });
  if (error) console.error("[clear-must-change]", error.message);
}

/** Blocks or restores sign-in at the auth layer (in addition to profiles.is_active). */
export async function setAuthBan(userId: string, banned: boolean) {
  const admin = createSupabaseAdminClient();
  const { error } = await admin.auth.admin.updateUserById(userId, { ban_duration: banned ? "876000h" : "none" });
  if (error) console.error("[auth-ban]", error);
}
