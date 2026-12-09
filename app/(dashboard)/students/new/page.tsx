import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { requirePagePermission } from "@/lib/auth/guards";
import { withRLS } from "@/lib/db/with-rls";
import { branchesFor } from "@/lib/services/people/people-page";
import { NewStudentForm } from "@/components/people/student-form";
import { PageHeader } from "@/components/layout/page-header";

export const metadata = { title: "New student" };

export default async function NewStudentPage() {
  const user = await requirePagePermission("students:write");
  const branches = await withRLS(user, (tx) => branchesFor(tx, user, "students:write"));

  return (
    <>
      <Link href="/students" className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Students
      </Link>
      <PageHeader
        title="New student"
        description="Register a student directly (walk-in, transfer, existing student). Students who came through a free trial are best converted from the pipeline, which keeps the lead history."
      />
      {branches.length === 0 ? (
        <p className="text-sm text-muted-foreground">No active branch to add students to.</p>
      ) : (
        <NewStudentForm branches={branches.map((b) => ({ id: b.id, name: b.name }))} defaultBranchId={branches[0]!.id} />
      )}
    </>
  );
}
