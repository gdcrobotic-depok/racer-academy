import Link from "next/link";
import { Plus } from "lucide-react";
import { requirePagePermission } from "@/lib/auth/guards";
import { withRLS } from "@/lib/db/with-rls";
import { CONTRACT_STATUS_LABEL, CONTRACT_STATUS_TONE, CONTRACT_STATUSES, PRICING_MODEL_LABEL } from "@/lib/constants/schools";
import { listContracts } from "@/lib/services/schools/contract.service";
import { schoolCaps, scopeIds } from "@/lib/services/schools/school-page";
import { dateKeyOfDateColumn } from "@/lib/utils/dates";
import { formatIDR, toRupiah } from "@/lib/utils/money";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils/cn";

export const metadata = { title: "School contracts" };

export default async function ContractsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requirePagePermission("schools:read");
  const raw = await searchParams;
  const status = typeof raw.status === "string" && (CONTRACT_STATUSES as readonly string[]).includes(raw.status) ? raw.status : undefined;
  const caps = schoolCaps(user);
  const contracts = await withRLS(user, (tx) => listContracts(tx, { branchIds: scopeIds(user), status }));

  return (
    <>
      <PageHeader
        title="Contracts & classes"
        description="Each signed contract runs as an on-site class: sessions appear in the instructor's schedule and attendance is taken as usual."
        actions={
          caps.manage ? (
            <Button asChild size="sm">
              <Link href="/schools/contracts/new">
                <Plus /> New contract
              </Link>
            </Button>
          ) : null
        }
      />
      <nav className="mb-4 flex flex-wrap gap-1" aria-label="Filter by status">
        {[undefined, ...CONTRACT_STATUSES].map((s) => (
          <Link
            key={s ?? "all"}
            href={s ? `/schools/contracts?status=${s}` : "/schools/contracts"}
            className={cn("rounded-full px-3 py-1 text-sm", status === s ? "bg-accent font-medium" : "text-muted-foreground hover:bg-muted")}
          >
            {s ? CONTRACT_STATUS_LABEL[s] : "All"}
          </Link>
        ))}
      </nav>
      <Card className="py-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Contract</TableHead>
              <TableHead>Term</TableHead>
              <TableHead>Pricing</TableHead>
              <TableHead className="text-right">Pupils</TableHead>
              <TableHead className="text-right">Sessions</TableHead>
              <TableHead className="text-right">Invoiced / collected</TableHead>
              <TableHead>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {contracts.length === 0 ? (
              <TableRow>
                <TableCell colSpan={7} className="h-24 text-center text-muted-foreground">
                  No contracts.
                </TableCell>
              </TableRow>
            ) : (
              contracts.map((c) => (
                <TableRow key={c.id}>
                  <TableCell className="whitespace-normal">
                    <Link href={`/schools/contracts/${c.id}`} className="font-medium hover:underline">
                      {c.school.name}
                    </Link>
                    <span className="block text-xs text-muted-foreground">
                      {c.number} · {c.title} · {c.course.name} · {c.branch.code}
                    </span>
                  </TableCell>
                  <TableCell className="text-sm">
                    {c.academicYear} {c.termLabel}
                    <span className="block text-xs text-muted-foreground">
                      {dateKeyOfDateColumn(c.startDate)} – {dateKeyOfDateColumn(c.endDate)}
                    </span>
                  </TableCell>
                  <TableCell className="text-sm">
                    {PRICING_MODEL_LABEL[c.pricingModel]}
                    <span className="block text-xs text-muted-foreground tabular-nums">
                      {c.pricingModel === "PER_STUDENT_MONTHLY"
                        ? `${formatIDR(toRupiah(c.pricePerStudent))}/pupil${c.minBilledStudents ? ` · min ${c.minBilledStudents}` : ""}`
                        : formatIDR(toRupiah(c.flatFee))}
                    </span>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{c.activeStudents}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {c.sessionsDone}/{c.plannedSessions ?? "—"}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatIDR(c.invoiced)}
                    <span className="block text-xs text-muted-foreground">{formatIDR(c.collected)}</span>
                  </TableCell>
                  <TableCell>
                    <Badge variant={CONTRACT_STATUS_TONE[c.status]}>{CONTRACT_STATUS_LABEL[c.status]}</Badge>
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
