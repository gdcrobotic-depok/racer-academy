import Link from "next/link";
import { ExternalLink, Search } from "lucide-react";
import { branchWhere, requirePagePermission } from "@/lib/auth/guards";
import { hasPermission } from "@/lib/auth/permissions";
import { prisma } from "@/lib/db/prisma";
import {
  REGISTRATION_STATUS_LABEL,
  REGISTRATION_STATUS_VARIANT,
  REGISTRATION_STATUSES,
} from "@/lib/constants/registration";
import { listRegistrations } from "@/lib/services/registration/registration.service";
import { formatDateTime, DEFAULT_TIMEZONE } from "@/lib/utils/dates";
import { formatIDR, toRupiah } from "@/lib/utils/money";
import { registrationListQuerySchema } from "@/lib/validations/registration";
import { TransferAccountForm } from "@/components/registration/registration-admin";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export const metadata = { title: "Registrations" };

const PAGE_SIZE = 25;

export default async function RegistrationsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requirePagePermission("billing:read");
  const query = registrationListQuerySchema.parse(await searchParams);
  const canManageSettings = hasPermission(user.roles, "settings:manage");

  // Service connection, scoped explicitly to the branches billing:read reaches.
  const [{ rows, total, waiting }, settings] = await Promise.all([
    listRegistrations(prisma, {
      branchFilter: branchWhere(user, "billing:read"),
      q: query.q,
      status: query.status,
      page: query.page,
      pageSize: PAGE_SIZE,
    }),
    canManageSettings ? prisma.registrationSettings.findUnique({ where: { id: 1 } }) : null,
  ]);

  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const pageHref = (page: number) => {
    const params = new URLSearchParams();
    if (query.q) params.set("q", query.q);
    if (query.status) params.set("status", query.status);
    params.set("page", String(page));
    return `/billing/registrations?${params}`;
  };

  return (
    <>
      <PageHeader
        title="Registrations"
        description={`${total} online registration${total === 1 ? "" : "s"}${waiting ? ` · ${waiting} transfer proof${waiting === 1 ? "" : "s"} to verify` : ""}`}
        actions={
          <Button asChild variant="outline">
            <a href="/daftar" target="_blank" rel="noopener noreferrer">
              <ExternalLink /> Public form
            </a>
          </Button>
        }
      />

      {canManageSettings ? (
        <Card className="mb-6">
          <CardHeader>
            <CardTitle>Bank account for manual transfers</CardTitle>
          </CardHeader>
          <CardContent>
            <TransferAccountForm
              initial={{
                bankName: settings?.bankName ?? "",
                accountNumber: settings?.accountNumber ?? "",
                accountName: settings?.accountName ?? "",
              }}
            />
            {!settings?.accountNumber ? (
              <p className="mt-2 text-sm text-warning">Not set — parents only see the online payment option until you fill this in.</p>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      <Card className="gap-4 py-4">
        <CardContent className="px-4">
          <form className="flex flex-col gap-2 sm:flex-row" role="search">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input name="q" defaultValue={query.q} placeholder="Search parent, child or phone" className="pl-9" aria-label="Search registrations" />
            </div>
            <div className="sm:w-56">
              <NativeSelect name="status" defaultValue={query.status ?? ""} aria-label="Filter by status">
                <option value="">All statuses</option>
                {REGISTRATION_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {REGISTRATION_STATUS_LABEL[s]}
                  </option>
                ))}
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
              <TableHead>Child</TableHead>
              <TableHead>Parent</TableHead>
              <TableHead>Class</TableHead>
              <TableHead className="text-right">First invoice</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Registered</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} className="py-8 text-center text-muted-foreground">
                  No registrations yet.
                </TableCell>
              </TableRow>
            ) : null}
            {rows.map((r) => (
              <TableRow key={r.id}>
                <TableCell>
                  <Link href={`/billing/registrations/${r.id}`} className="font-medium hover:underline">
                    {r.childName}
                  </Link>
                  <span className="block text-xs text-muted-foreground">{r.childAge} th</span>
                </TableCell>
                <TableCell>
                  {r.parentName}
                  <span className="block text-xs text-muted-foreground">{r.parentPhone}</span>
                </TableCell>
                <TableCell>
                  {r.batch.course.name}
                  <span className="block text-xs text-muted-foreground">
                    {r.branch.code} · {r.batch.code} · {r.plan.name}
                  </span>
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {formatIDR(toRupiah(r.invoice.total))}
                  <span className="block text-xs text-muted-foreground">{r.invoice.number}</span>
                </TableCell>
                <TableCell>
                  <Badge variant={REGISTRATION_STATUS_VARIANT[r.status]}>{REGISTRATION_STATUS_LABEL[r.status]}</Badge>
                </TableCell>
                <TableCell className="text-sm text-muted-foreground">{formatDateTime(r.createdAt, DEFAULT_TIMEZONE, "en-GB")}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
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
