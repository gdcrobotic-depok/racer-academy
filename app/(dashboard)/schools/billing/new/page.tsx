import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { requirePagePermission } from "@/lib/auth/guards";
import { withRLS } from "@/lib/db/with-rls";
import { schoolOptions, scopeIds, todayKey } from "@/lib/services/schools/school-page";
import { PageHeader } from "@/components/layout/page-header";
import { ManualSchoolInvoiceForm } from "@/components/schools/billing-forms";
import { Card, CardContent } from "@/components/ui/card";

export const metadata = { title: "Manual school invoice" };

export default async function NewSchoolInvoicePage() {
  const user = await requirePagePermission("billing:write");
  const ids = scopeIds(user, "billing:write");
  const [schools, contracts] = await withRLS(user, async (tx) => [
    await schoolOptions(tx, ids),
    await tx.schoolContract.findMany({
      where: { status: { in: ["ACTIVE", "COMPLETED", "TERMINATED"] }, ...(ids ? { branchId: { in: ids } } : {}) },
      orderBy: { startDate: "desc" },
      select: { id: true, number: true, title: true, schoolId: true },
    }),
  ] as const);

  return (
    <>
      <Link href="/schools/billing" className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> School billing
      </Link>
      <PageHeader title="Manual school invoice" description="For one-off charges (competition fees, kit purchases, extra sessions). Programme fees are billed automatically from the contract." />
      <Card>
        <CardContent>
          <ManualSchoolInvoiceForm schools={schools} contracts={contracts.map((c) => ({ id: c.id, label: `${c.number} · ${c.title}`, schoolId: c.schoolId }))} today={todayKey()} />
        </CardContent>
      </Card>
    </>
  );
}
