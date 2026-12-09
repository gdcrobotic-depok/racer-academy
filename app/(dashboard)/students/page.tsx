import Link from "next/link";
import { Plus, Search } from "lucide-react";
import { branchWhere, requirePagePermission } from "@/lib/auth/guards";
import { hasPermission } from "@/lib/auth/permissions";
import { withRLS } from "@/lib/db/with-rls";
import { listStudents } from "@/lib/services/people/student.service";
import { studentListQuerySchema } from "@/lib/validations/student";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export const metadata = { title: "Students" };

const PAGE_SIZE = 30;

function ageFrom(dob: Date | null): string {
  if (!dob) return "—";
  const now = new Date();
  let age = now.getUTCFullYear() - dob.getUTCFullYear();
  const m = now.getUTCMonth() - dob.getUTCMonth();
  if (m < 0 || (m === 0 && now.getUTCDate() < dob.getUTCDate())) age -= 1;
  return String(age);
}

export default async function StudentsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requirePagePermission("students:read");
  const query = studentListQuerySchema.parse(await searchParams);

  const { rows, total } = await withRLS(user, (tx) =>
    listStudents(tx, {
      branchFilter: branchWhere(user, "students:read"),
      q: query.q,
      status: query.status,
      page: query.page,
      pageSize: PAGE_SIZE,
    }),
  );
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const pageHref = (page: number) => {
    const p = new URLSearchParams();
    if (query.q) p.set("q", query.q);
    if (query.status) p.set("status", query.status);
    p.set("page", String(page));
    return `/students?${p}`;
  };

  return (
    <>
      <PageHeader
        title="Students"
        description={`${total} student${total === 1 ? "" : "s"}`}
        actions={
          <>
            <Button asChild variant="outline">
              <Link href="/crm/pipeline">Convert from pipeline</Link>
            </Button>
            {hasPermission(user.roles, "students:write") ? (
              <Button asChild>
                <Link href="/students/new">
                  <Plus /> New student
                </Link>
              </Button>
            ) : null}
          </>
        }
      />
      <Card className="gap-4 py-4">
        <CardContent className="px-4">
          <form role="search" className="flex flex-col gap-2 sm:flex-row">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input name="q" defaultValue={query.q} placeholder="Name, student code or parent phone" className="pl-9" aria-label="Search students" />
            </div>
            <div className="sm:w-44">
              <NativeSelect name="status" defaultValue={query.status ?? ""} aria-label="Status">
                <option value="">All statuses</option>
                <option value="ACTIVE">Active</option>
                <option value="INACTIVE">Inactive</option>
                <option value="GRADUATED">Graduated</option>
              </NativeSelect>
            </div>
            <Button type="submit" variant="secondary">
              Filter
            </Button>
          </form>
        </CardContent>

        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Student</TableHead>
              <TableHead>Age</TableHead>
              <TableHead>Primary guardian</TableHead>
              <TableHead>Classes</TableHead>
              <TableHead>Branch</TableHead>
              <TableHead>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} className="h-24 text-center text-muted-foreground">
                  No students found.
                </TableCell>
              </TableRow>
            ) : (
              rows.map((s) => {
                const guardian = s.guardians[0]?.guardian;
                return (
                  <TableRow key={s.id}>
                    <TableCell>
                      <Link href={`/students/${s.id}`} className="font-medium hover:underline">
                        {s.fullName}
                      </Link>
                      <span className="block text-xs text-muted-foreground">{s.studentCode}</span>
                    </TableCell>
                    <TableCell>{ageFrom(s.dateOfBirth)}</TableCell>
                    <TableCell>
                      {guardian ? (
                        <>
                          {guardian.fullName}
                          <span className="block text-xs text-muted-foreground">{guardian.phone}</span>
                        </>
                      ) : (
                        "—"
                      )}
                    </TableCell>
                    <TableCell className="whitespace-normal">
                      {s.enrollments.length === 0
                        ? "—"
                        : s.enrollments.map((e) => e.batch.course.name).join(", ")}
                    </TableCell>
                    <TableCell>{s.branch.code}</TableCell>
                    <TableCell>
                      <Badge variant={s.status === "ACTIVE" ? "success" : "outline"} className="capitalize">
                        {s.status.toLowerCase()}
                      </Badge>
                    </TableCell>
                  </TableRow>
                );
              })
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
