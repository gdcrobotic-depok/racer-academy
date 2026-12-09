import Link from "next/link";
import { Search } from "lucide-react";
import { branchWhere, requirePagePermission } from "@/lib/auth/guards";
import { withRLS } from "@/lib/db/with-rls";
import { LEAD_STATUS_LABEL, LEAD_STATUSES } from "@/lib/constants/crm";
import { listLeads } from "@/lib/services/crm/lead.service";
import { leadListQuerySchema } from "@/lib/validations/lead";
import { LeadsTable, type LeadRow } from "@/components/crm/leads-table";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";

export const metadata = { title: "Leads" };

const PAGE_SIZE = 25;

export default async function LeadsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requirePagePermission("crm:read");
  const query = leadListQuerySchema.parse(await searchParams);

  const { rows, total } = await withRLS(user, (tx) =>
    listLeads(tx, {
      branchFilter: branchWhere(user, "crm:read"),
      q: query.q,
      status: query.status,
      page: query.page,
      pageSize: PAGE_SIZE,
    }),
  );

  const data: LeadRow[] = rows.map((r) => ({
    id: r.id,
    childName: r.childName,
    childAge: r.childAge,
    parentName: r.parentName,
    parentPhone: r.parentPhone,
    status: r.status,
    source: r.source,
    branchCode: r.branch.code,
    courseName: r.preferredCourse?.name ?? null,
    ownerName: r.assignedTo?.fullName ?? null,
    createdAt: r.createdAt.toISOString(),
  }));

  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const pageHref = (page: number) => {
    const params = new URLSearchParams();
    if (query.q) params.set("q", query.q);
    if (query.status) params.set("status", query.status);
    params.set("page", String(page));
    return `/crm/leads?${params}`;
  };

  return (
    <>
      <PageHeader
        title="Leads"
        description={`${total} lead${total === 1 ? "" : "s"}`}
        actions={
          <Button asChild variant="outline">
            <Link href="/crm/pipeline">Open pipeline</Link>
          </Button>
        }
      />

      <Card className="gap-4 py-4">
        <CardContent className="px-4">
          <form className="flex flex-col gap-2 sm:flex-row" role="search">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                name="q"
                defaultValue={query.q}
                placeholder="Search parent, child or phone"
                className="pl-9"
                aria-label="Search leads"
              />
            </div>
            <div className="sm:w-48">
              <NativeSelect name="status" defaultValue={query.status ?? ""} aria-label="Filter by status">
                <option value="">All statuses</option>
                {LEAD_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {LEAD_STATUS_LABEL[s]}
                  </option>
                ))}
              </NativeSelect>
            </div>
            <Button type="submit" variant="secondary">
              Filter
            </Button>
          </form>
        </CardContent>
        <LeadsTable data={data} />
        {pages > 1 ? (
          <CardContent className="flex items-center justify-between px-4 text-sm text-muted-foreground">
            <span>
              Page {query.page} of {pages}
            </span>
            <div className="flex gap-2">
              <Button asChild variant="outline" size="sm" aria-disabled={query.page <= 1}>
                <Link href={pageHref(Math.max(1, query.page - 1))}>Previous</Link>
              </Button>
              <Button asChild variant="outline" size="sm" aria-disabled={query.page >= pages}>
                <Link href={pageHref(Math.min(pages, query.page + 1))}>Next</Link>
              </Button>
            </div>
          </CardContent>
        ) : null}
      </Card>
    </>
  );
}
