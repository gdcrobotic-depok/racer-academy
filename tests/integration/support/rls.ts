import { prisma, type Db } from "@/lib/db/prisma";
import { withRLS } from "@/lib/db/with-rls";

/** Runs `fn` with Postgres RLS applied as `user` — the same path the app uses. */
export function asUser<T>(user: { id: string; email: string }, fn: (tx: Db) => Promise<T>) {
  return withRLS(user, fn);
}

/** Runs `fn` as the unauthenticated API role (what a leaked anon key could do). */
export function asAnon<T>(fn: (tx: Db) => Promise<T>) {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe("set local role anon");
    return fn(tx);
  });
}

export const ids = (rows: { id: string }[]) => rows.map((r) => r.id).sort();
