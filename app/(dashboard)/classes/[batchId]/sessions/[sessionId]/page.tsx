import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { z } from "zod";
import { requirePagePermission } from "@/lib/auth/guards";
import { hasPermission } from "@/lib/auth/permissions";
import { withRLS } from "@/lib/db/with-rls";
import { getSessionView } from "@/lib/services/operations/attendance.service";
import { ManagerSessionPanel } from "@/components/attendance/manager-session-panel";

export const metadata = { title: "Session" };

export default async function ManagerSessionPage({ params }: { params: Promise<{ batchId: string; sessionId: string }> }) {
  const user = await requirePagePermission("classes:manage");
  const { batchId, sessionId } = await params;
  if (!z.uuid().safeParse(sessionId).success) notFound();

  const session = await withRLS(user, (tx) => getSessionView(tx, sessionId));
  if (!session || session.batchId !== batchId || !hasPermission(user.roles, "classes:manage", session.branchId)) notFound();

  return (
    <>
      <Link href={`/classes/${batchId}`} className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> {session.batchName}
      </Link>
      <ManagerSessionPanel session={session} />
    </>
  );
}
