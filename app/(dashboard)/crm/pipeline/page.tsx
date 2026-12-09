import { branchWhere, requirePagePermission } from "@/lib/auth/guards";
import { hasPermission } from "@/lib/auth/permissions";
import { withRLS } from "@/lib/db/with-rls";
import { getPipeline } from "@/lib/services/crm/lead.service";
import { PipelineBoard, type PipelineColumn } from "@/components/crm/pipeline-board";
import { PageHeader } from "@/components/layout/page-header";

export const metadata = { title: "Pipeline" };

export default async function PipelinePage() {
  const user = await requirePagePermission("crm:read");
  const columns = await withRLS(user, (tx) => getPipeline(tx, branchWhere(user, "crm:read")));

  const data: PipelineColumn[] = columns.map((c) => ({
    status: c.status,
    total: c.total,
    leads: c.leads.map((l) => ({
      id: l.id,
      childName: l.childName,
      childAge: l.childAge,
      parentName: l.parentName,
      branchCode: l.branch.code,
      courseName: l.preferredCourse?.name ?? null,
      trialAt: l.trialBookings[0]?.slot.startsAt.toISOString() ?? null,
    })),
  }));

  return (
    <>
      <PageHeader
        title="Pipeline"
        description="Drag a card to drop or reopen a lead. Booking, attendance and conversion happen on the lead page."
      />
      <PipelineBoard columns={data} canWrite={hasPermission(user.roles, "crm:write")} />
    </>
  );
}
