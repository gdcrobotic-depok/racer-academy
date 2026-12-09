import "server-only";
import { prisma, type Db } from "@/lib/db/prisma";
import { AppError, Errors } from "@/lib/utils/errors";
import { inviteOrFindUser } from "./auth-invite";

/** Existing guardians in the branch with this phone — offered as "sibling" matches in the wizard. */
export async function findGuardiansByPhone(db: Db, branchId: string, phone: string) {
  return db.guardian.findMany({
    where: { branchId, phone },
    select: {
      id: true,
      fullName: true,
      phone: true,
      email: true,
      students: { select: { student: { select: { fullName: true } } } },
    },
  });
}

/**
 * Invites a guardian to the parent portal: creates the Supabase Auth user (the DB trigger
 * creates the profile), links guardian.user_id and grants the PARENT role for the branch.
 * If an account with that email already exists, it is linked instead.
 * Runs on the service connection; the caller must authorise (students:write on the branch).
 */
export async function inviteGuardianToPortal(guardianId: string): Promise<{ email: string; linkedExisting: boolean }> {
  const guardian = await prisma.guardian.findUnique({
    where: { id: guardianId },
    select: { id: true, email: true, fullName: true, userId: true, branchId: true },
  });
  if (!guardian) throw Errors.notFound("Guardian");
  if (!guardian.email) throw new AppError("VALIDATION", "Add an email address for this guardian first.");
  if (guardian.userId) throw new AppError("CONFLICT", "This guardian already has portal access.");

  const email = guardian.email.toLowerCase();
  const { userId, existing: linkedExisting } = await inviteOrFindUser(email, guardian.fullName);

  const alreadyLinked = await prisma.guardian.findUnique({ where: { userId }, select: { id: true } });
  if (alreadyLinked) throw new AppError("CONFLICT", "That account is already linked to another guardian.");

  await prisma.$transaction(async (tx) => {
    await tx.guardian.update({ where: { id: guardian.id }, data: { userId } });
    const role = await tx.userRole.findFirst({
      where: { userId, role: "PARENT", branchId: guardian.branchId },
      select: { id: true },
    });
    if (!role) await tx.userRole.create({ data: { userId, role: "PARENT", branchId: guardian.branchId } });
  });

  return { email, linkedExisting };
}
