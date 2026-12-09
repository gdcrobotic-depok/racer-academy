import { requirePagePermission } from "@/lib/auth/guards";
import { withRLS } from "@/lib/db/with-rls";
import { listBranches } from "@/lib/services/settings/organisation.service";
import { BranchEditor } from "@/components/settings/branch-editor";
import { PageHeader } from "@/components/layout/page-header";

export const metadata = { title: "Branches" };

export default async function BranchesPage() {
  const user = await requirePagePermission("settings:manage");
  const branches = await withRLS(user, (tx) => listBranches(tx));

  return (
    <>
      <PageHeader
        title="Branches"
        description="The branch code appears in invoice, journal and student numbers and in the kiosk URL, so it cannot be changed later."
      />
      <BranchEditor
        branches={branches.map((b) => ({
          id: b.id,
          code: b.code,
          name: b.name,
          city: b.city ?? "",
          address: b.address ?? "",
          phone: b.phone ?? "",
          email: b.email ?? "",
          timezone: b.timezone,
          isActive: b.isActive,
          stats: `${b._count.rooms} rooms · ${b._count.students} active students · ${b._count.batches} open batches`,
        }))}
      />
    </>
  );
}
