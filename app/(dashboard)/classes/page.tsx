import Link from "next/link";
import { Plus } from "lucide-react";
import { branchWhere, requirePagePermission } from "@/lib/auth/guards";
import { withRLS } from "@/lib/db/with-rls";
import { BATCH_STATUS_LABEL, scheduleSummary } from "@/lib/constants/operations";
import { listBatches } from "@/lib/services/operations/batch.service";
import { formatDateTime } from "@/lib/utils/dates";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export const metadata = { title: "Classes" };

export default async function ClassesPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const user = await requirePagePermission("classes:manage");
  const { status = "ACTIVE" } = await searchParams;
  const batches = await withRLS(user, (tx) => listBatches(tx, branchWhere(user, "classes:manage"), status === "ALL" ? undefined : status));

  return (
    <>
      <PageHeader
        title="Classes"
        description="Batches with their weekly schedule, roster and kits."
        actions={
          <>
            <Button asChild variant="outline" size="sm">
              <Link href={status === "ALL" ? "/classes" : "/classes?status=ALL"}>
                {status === "ALL" ? "Active only" : "Show all"}
              </Link>
            </Button>
            <Button asChild size="sm">
              <Link href="/classes/new">
                <Plus /> New batch
              </Link>
            </Button>
          </>
        }
      />
      <Card className="py-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Batch</TableHead>
              <TableHead>Schedule</TableHead>
              <TableHead>Teacher</TableHead>
              <TableHead>Students</TableHead>
              <TableHead>Next session</TableHead>
              <TableHead>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {batches.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} className="h-24 text-center text-muted-foreground">
                  No batches yet. Create one to start scheduling classes.
                </TableCell>
              </TableRow>
            ) : (
              batches.map((b) => (
                <TableRow key={b.id}>
                  <TableCell>
                    <Link href={`/classes/${b.id}`} className="font-medium hover:underline">
                      {b.course.name}
                    </Link>
                    <span className="block text-xs text-muted-foreground">
                      {b.name} · {b.code}
                    </span>
                  </TableCell>
                  <TableCell className="whitespace-normal">{scheduleSummary(b.schedules) || "—"}</TableCell>
                  <TableCell>{b.primaryTeacher.user.fullName}</TableCell>
                  <TableCell className="tabular-nums">
                    {b._count.enrollments}/{b.capacity}
                  </TableCell>
                  <TableCell>{b.sessions[0] ? formatDateTime(b.sessions[0].startsAt, b.branch.timezone, "en-GB") : "—"}</TableCell>
                  <TableCell>
                    <Badge variant={b.status === "ONGOING" ? "success" : b.status === "OPEN" ? "info" : "outline"}>
                      {BATCH_STATUS_LABEL[b.status]}
                    </Badge>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </Card>
    </>
  );
}
