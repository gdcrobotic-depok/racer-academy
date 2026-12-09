import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { z } from "zod";
import { requirePagePermission } from "@/lib/auth/guards";
import { hasPermission } from "@/lib/auth/permissions";
import { withRLS } from "@/lib/db/with-rls";
import { getSessionView } from "@/lib/services/operations/attendance.service";
import { TeacherSessionPanel } from "@/components/attendance/manager-session-panel";

export const metadata = { title: "Session" };

export default async function TeacherSessionPage({ params }: { params: Promise<{ sessionId: string }> }) {
  const user = await requirePagePermission("teach:access");
  const { sessionId } = await params;
  if (!z.uuid().safeParse(sessionId).success) notFound();

  const session = await withRLS(user, (tx) => getSessionView(tx, sessionId));
  if (!session) notFound();
  const own = user.teacherId === session.teacherId;
  if (!own && !hasPermission(user.roles, "classes:manage", session.branchId)) notFound();

  return (
    <>
      <Link href="/teach" className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Today
      </Link>
      <TeacherSessionPanel session={session} />
    </>
  );
}
