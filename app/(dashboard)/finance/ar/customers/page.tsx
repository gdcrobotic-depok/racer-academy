import Link from "next/link";
import { Search } from "lucide-react";
import { requirePagePermission } from "@/lib/auth/guards";
import { branchScope } from "@/lib/auth/permissions";
import { withRLS } from "@/lib/db/with-rls";
import { listGuardians } from "@/lib/services/people/people-admin.service";
import { guardianListQuerySchema } from "@/lib/validations/people";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

export const metadata = { title: "Customer cards" };

export default async function CustomerCardsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requirePagePermission("finance:read");
  const query = guardianListQuerySchema.parse(await searchParams);
  const scope = branchScope(user.roles, "finance:read");
  const { rows, total } = await withRLS(user, (tx) =>
    listGuardians(tx, { branchFilter: scope.all ? {} : { branchId: { in: scope.branchIds } }, q: query.q, page: query.page, pageSize: 40 }),
  );

  return (
    <>
      <PageHeader title="Customer cards" description="Every invoice, payment, credit note and write-off of a parent with a running balance." />
      <Card className="max-w-3xl gap-4 py-4">
        <CardContent className="px-4">
          <form role="search" className="flex gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input name="q" defaultValue={query.q} placeholder="Parent name, phone, email or child's name" className="pl-9" aria-label="Search parents" />
            </div>
            <Button type="submit" variant="secondary">
              Search
            </Button>
          </form>
        </CardContent>
        <ul className="divide-y">
          {rows.map((g) => (
            <li key={g.id} className="flex items-center justify-between gap-2 px-4 py-2 text-sm">
              <span>
                <Link href={`/finance/ar/customers/${g.id}`} className="font-medium hover:underline">
                  {g.fullName}
                </Link>
                <span className="ml-2 text-muted-foreground">{g.students.map((s) => s.student.fullName).join(", ") || "no children linked"}</span>
              </span>
              <span className="text-xs text-muted-foreground">{g.branch.code}</span>
            </li>
          ))}
          {rows.length === 0 ? <li className="px-4 py-8 text-center text-sm text-muted-foreground">No parents found.</li> : null}
        </ul>
        {total > rows.length ? <p className="px-4 text-xs text-muted-foreground">Showing {rows.length} of {total}. Narrow the search.</p> : null}
      </Card>
    </>
  );
}
