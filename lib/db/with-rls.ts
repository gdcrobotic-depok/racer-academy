import "server-only";
import { prisma, type Db } from "./prisma";

interface RlsIdentity {
  id: string;
  email: string | null;
}

/**
 * Runs `fn` in a transaction where Postgres RLS policies apply as if the request
 * came from `user` through Supabase: the claims are set for `auth.uid()` and the
 * role is switched to `authenticated`. Both settings are transaction-local, so they
 * are safe with the transaction pooler.
 *
 * Remember: queries on teacher_profiles must use an explicit `select` — the PIN hash
 * and pay-rate columns are not granted to `authenticated`.
 */
export async function withRLS<T>(user: RlsIdentity, fn: (tx: Db) => Promise<T>): Promise<T> {
  const claims = JSON.stringify({ sub: user.id, role: "authenticated", email: user.email });

  return prisma.$transaction(
    async (tx) => {
      await tx.$queryRaw`select set_config('request.jwt.claims', ${claims}, true)`;
      await tx.$executeRawUnsafe("set local role authenticated");
      return fn(tx);
    },
    { maxWait: 5_000, timeout: 15_000 },
  );
}
