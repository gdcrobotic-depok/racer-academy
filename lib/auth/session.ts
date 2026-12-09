import "server-only";
import { headers } from "next/headers";
import { cache } from "react";
import { prisma } from "@/lib/db/prisma";
import { VERIFIED_USER_HEADER, VERIFIED_USER_PURPOSE } from "@/lib/supabase/proxy";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { verifyToken } from "@/lib/utils/crypto";
import type { RoleGrant } from "./permissions";

export interface AuthUser {
  id: string;
  email: string | null;
  fullName: string;
  roles: RoleGrant[];
  /** teacher_profiles.id when the user is an active teacher. */
  teacherId: string | null;
}

/** The user id the proxy verified for this request (signed header), if any. */
async function proxyVerifiedUserId(): Promise<string | null> {
  const token = (await headers()).get(VERIFIED_USER_HEADER);
  if (!token) return null;
  return verifyToken<{ sub: string }>(VERIFIED_USER_PURPOSE, token)?.sub ?? null;
}

/**
 * The signed-in user with roles, memoised per request.
 * Identity is never taken from the unverified cookie session: the proxy verified the
 * JWT for this same request (signed header); routes the proxy doesn't cover fall back
 * to getUser() against Supabase Auth.
 */
export const getCurrentUser = cache(async (): Promise<AuthUser | null> => {
  let userId = await proxyVerifiedUserId();
  if (!userId) {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) return null;
    userId = data.user.id;
  }

  const profile = await prisma.profile.findUnique({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      fullName: true,
      isActive: true,
      roles: { select: { role: true, branchId: true } },
      teacherProfile: { select: { id: true, isActive: true } },
    },
  });
  if (!profile?.isActive) return null;

  return {
    id: profile.id,
    email: profile.email,
    fullName: profile.fullName,
    roles: profile.roles,
    teacherId: profile.teacherProfile?.isActive ? profile.teacherProfile.id : null,
  };
});
