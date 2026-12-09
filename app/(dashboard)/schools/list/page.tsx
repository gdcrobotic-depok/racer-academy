import Link from "next/link";
import { Search } from "lucide-react";
import { requirePagePermission } from "@/lib/auth/guards";
import { withRLS } from "@/lib/db/with-rls";
import { DEAL_STAGE_LABEL, DEAL_STAGE_TONE, SCHOOL_LEVEL_LABEL } from "@/lib/constants/schools";
import { listSchools } from "@/lib/services/schools/school.service";
import { schoolCaps, scopeIds, staffOptions, writableBranches } from "@/lib/services/schools/school-page";
import { formatIDR, toRupiah } from "@/lib/utils/money";
import { PageHeader } from "@/components/layout/page-header";
import { SchoolForm } from "@/components/schools/school-forms";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export const metadata = { title: "Schools" };

export default async function SchoolListPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requirePagePermission("schools:read");
  const raw = await searchParams;
  const q = typeof raw.q === "string" ? raw.q.trim().slice(0, 80) : "";
  const all = raw.all === "1";
  const caps = schoolCaps(user);
  const ids = scopeIds(user);
  const [schools, branches] = await withRLS(user, async (tx) => [await listSchools(tx, { branchIds: ids, q: q || undefined, includeInactive: all }), caps.manage ? await writableBranches(tx, user) : []] as const);
  const staff = caps.manage ? await staffOptions(ids) : [];

  return (
    <>
      <PageHeader title="Schools" description={`${schools.length} school(s) — prospects and partners`} />
      <div className="grid gap-6 xl:grid-cols-[1fr_24rem]">
        <div className="grid content-start gap-3">
          <form className="flex flex-wrap items-center gap-2">
            <div className="relative w-72">
              <Search className="absolute top-2.5 left-2.5 size-4 text-muted-foreground" aria-hidden />
              <Input name="q" defaultValue={q} placeholder="Search name, city, code" className="pl-8" aria-label="Search schools" />
            </div>
            <label className="flex items-center gap-1.5 text-sm">
              <input type="checkbox" name="all" value="1" defaultChecked={all} className="size-4 accent-[var(--primary)]" /> Include inactive
            </label>
          </form>
          <Card className="py-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>School</TableHead>
                  <TableHead>Main contact</TableHead>
                  <TableHead>Pipeline</TableHead>
                  <TableHead className="text-right">Owed</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {schools.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={4} className="h-24 text-center text-muted-foreground">
                      No schools yet{caps.manage ? " — add the first one on the right." : "."}
                    </TableCell>
                  </TableRow>
                ) : (
                  schools.map((s) => {
                    const owed = s.invoices.reduce((t, i) => t + toRupiah(i.total) - toRupiah(i.amountPaid), 0);
                    const deal = s.deals[0];
                    return (
                      <TableRow key={s.id} className={s.isActive ? "" : "opacity-60"}>
                        <TableCell className="whitespace-normal">
                          <Link href={`/schools/${s.id}`} className="font-medium hover:underline">
                            {s.name}
                          </Link>
                          <span className="block text-xs text-muted-foreground">
                            {s.code} · {SCHOOL_LEVEL_LABEL[s.level]}
                            {s.city ? ` · ${s.city}` : ""} · {s.branch.code}
                            {s.owner ? ` · ${s.owner.fullName}` : ""}
                          </span>
                        </TableCell>
                        <TableCell className="whitespace-normal text-sm">
                          {s.contacts[0] ? (
                            <>
                              {s.contacts[0].fullName}
                              <span className="block text-xs text-muted-foreground">{[s.contacts[0].position, s.contacts[0].phone].filter(Boolean).join(" · ")}</span>
                            </>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </TableCell>
                        <TableCell>
                          {s.contracts.length ? <Badge variant="success">{s.contracts.length} active contract(s)</Badge> : null}
                          {deal ? <Badge variant={DEAL_STAGE_TONE[deal.stage]}>{DEAL_STAGE_LABEL[deal.stage]}</Badge> : null}
                          {!deal && !s.contracts.length ? <span className="text-xs text-muted-foreground">No open opportunity</span> : null}
                        </TableCell>
                        <TableCell className={`text-right tabular-nums ${owed ? "" : "text-muted-foreground"}`}>{owed ? formatIDR(owed) : "—"}</TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </Card>
        </div>
        {caps.manage ? (
          <Card className="h-fit">
            <CardHeader>
              <CardTitle>Add a school</CardTitle>
            </CardHeader>
            <CardContent>
              <SchoolForm branches={branches} staff={staff} />
            </CardContent>
          </Card>
        ) : null}
      </div>
    </>
  );
}
