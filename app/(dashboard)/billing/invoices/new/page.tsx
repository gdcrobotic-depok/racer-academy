import { branchWhere, requirePagePermission } from "@/lib/auth/guards";
import { withRLS } from "@/lib/db/with-rls";
import { InvoiceForm, type GuardianOption } from "@/components/billing/invoice-form";
import { PageHeader } from "@/components/layout/page-header";

export const metadata = { title: "New invoice" };

export default async function NewInvoicePage() {
  const user = await requirePagePermission("billing:write");
  const scope = branchWhere(user, "billing:write");

  const { branches, guardians } = await withRLS(user, async (tx) => {
    const [branches, guardians] = await Promise.all([
      tx.branch.findMany({
        where: { isActive: true, ...(scope.branchId ? { id: scope.branchId } : {}) },
        orderBy: { name: "asc" },
        select: { id: true, name: true },
      }),
      tx.guardian.findMany({
        where: scope,
        orderBy: { fullName: "asc" },
        take: 2000,
        select: {
          id: true,
          branchId: true,
          fullName: true,
          phone: true,
          students: { select: { student: { select: { id: true, fullName: true } } } },
        },
      }),
    ]);
    return { branches, guardians };
  });

  const options: GuardianOption[] = guardians.map((g) => ({
    id: g.id,
    branchId: g.branchId,
    label: `${g.fullName} · ${g.phone}`,
    students: g.students.map((s) => s.student),
  }));

  return (
    <>
      <PageHeader title="New invoice" description="Class fees without a subscription, registration fees, kit sales, competitions and workshops. Tuition of Rp1.000.000 or more is posted as a term package, below that as a monthly fee." />
      <InvoiceForm branches={branches} guardians={options} />
    </>
  );
}
