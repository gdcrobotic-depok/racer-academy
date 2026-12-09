import Link from "next/link";
import { Plus, Search } from "lucide-react";
import { branchWhere, requirePagePermission } from "@/lib/auth/guards";
import { hasPermission } from "@/lib/auth/permissions";
import { withRLS } from "@/lib/db/with-rls";
import { listGuardians } from "@/lib/services/people/people-admin.service";
import { guardianListQuerySchema } from "@/lib/validations/people";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export const metadata = { title: "Parents" };

const PAGE_SIZE = 30;

export default async function ParentsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requirePagePermission("students:read");
  const query = guardianListQuerySchema.parse(await searchParams);
  const { rows, total } = await withRLS(user, (tx) =>
    listGuardians(tx, { branchFilter: branchWhere(user, "students:read"), q: query.q, page: query.page, pageSize: PAGE_SIZE }),
  );
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const pageHref = (page: number) => `/parents?${new URLSearchParams({ ...(query.q ? { q: query.q } : {}), page: String(page) })}`;

  return (
    <>
      <PageHeader
        title="Parents"
        description={`${total} parent${total === 1 ? "" : "s"} · contacts for WhatsApp reminders, invoices and the parent portal`}
        actions={
          hasPermission(user.roles, "students:write") ? (
            <Button asChild>
              <Link href="/parents/new">
                <Plus /> New parent
              </Link>
            </Button>
          ) : null
        }
      />
      <Card className="gap-4 py-4">
        <CardContent className="px-4">
          <form role="search" className="flex flex-col gap-2 sm:flex-row">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input name="q" defaultValue={query.q} placeholder="Parent name, phone, email or child's name" className="pl-9" aria-label="Search parents" />
            </div>
            <Button type="submit" variant="secondary">
              Search
            </Button>
          </form>
        </CardContent>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Parent</TableHead>
              <TableHead>Contact</TableHead>
              <TableHead>Children</TableHead>
              <TableHead>Branch</TableHead>
              <TableHead>Portal</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={5} className="h-24 text-center text-muted-foreground">
                  No parents found.
                </TableCell>
              </TableRow>
            ) : (
              rows.map((g) => (
                <TableRow key={g.id}>
                  <TableCell>
                    <Link href={`/parents/${g.id}`} className="font-medium hover:underline">
                      {g.fullName}
                    </Link>
                  </TableCell>
                  <TableCell>
                    {g.phone}
                    {g.email ? <span className="block text-xs text-muted-foreground">{g.email}</span> : null}
                  </TableCell>
                  <TableCell className="whitespace-normal">
                    {g.students.length === 0
                      ? "—"
                      : g.students.map((s, i) => (
                          <span key={s.student.id}>
                            {i ? ", " : ""}
                            <Link href={`/students/${s.student.id}`} className="hover:underline">
                              {s.student.fullName}
                            </Link>
                          </span>
                        ))}
                  </TableCell>
                  <TableCell>{g.branch.code}</TableCell>
                  <TableCell>{g.userId ? <Badge variant="success">Active</Badge> : <span className="text-muted-foreground">—</span>}</TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
        {pages > 1 ? (
          <CardContent className="flex items-center justify-between px-4 text-sm text-muted-foreground">
            <span>
              Page {query.page} of {pages}
            </span>
            <div className="flex gap-2">
              {query.page > 1 ? (
                <Button asChild variant="outline" size="sm">
                  <Link href={pageHref(query.page - 1)}>Previous</Link>
                </Button>
              ) : null}
              {query.page < pages ? (
                <Button asChild variant="outline" size="sm">
                  <Link href={pageHref(query.page + 1)}>Next</Link>
                </Button>
              ) : null}
            </div>
          </CardContent>
        ) : null}
      </Card>
    </>
  );
}
