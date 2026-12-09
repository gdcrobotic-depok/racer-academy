import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { requirePagePermission } from "@/lib/auth/guards";
import { withRLS } from "@/lib/db/with-rls";
import { branchesFor } from "@/lib/services/people/people-page";
import { GuardianForm } from "@/components/people/guardian-form";
import { PageHeader } from "@/components/layout/page-header";

export const metadata = { title: "New parent" };

export default async function NewParentPage() {
  const user = await requirePagePermission("students:write");
  const branches = await withRLS(user, (tx) => branchesFor(tx, user, "students:write"));

  return (
    <>
      <Link href="/parents" className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Parents
      </Link>
      <PageHeader title="New parent" description="Add a parent or guardian, then link them to their children from the student's edit page." />
      <div className="max-w-3xl">
        <GuardianForm branches={branches.map((b) => ({ id: b.id, name: b.name }))} />
      </div>
    </>
  );
}
