import Link from "next/link";
import { Search } from "lucide-react";
import { requirePagePermission } from "@/lib/auth/guards";
import { withRLS } from "@/lib/db/with-rls";
import { listUsers } from "@/lib/services/settings/staff.service";
import { InviteStaffForm } from "@/components/settings/invite-staff-form";
import { UserRow } from "@/components/settings/user-row";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

export const metadata = { title: "Users & roles" };

export default async function UsersPage({ searchParams }: { searchParams: Promise<{ q?: string; scope?: string }> }) {
  const user = await requirePagePermission("settings:manage");
  const { q: rawQ, scope: rawScope } = await searchParams;
  const q = rawQ?.trim().slice(0, 100) || undefined;
  const scope = rawScope === "all" ? "all" : "staff";

  const [users, branches] = await withRLS(user, (tx) =>
    Promise.all([
      listUsers(tx, { q, scope }),
      tx.branch.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true, code: true } }),
    ]),
  );

  return (
    <>
      <PageHeader
        title="Users & roles"
        description="Add staff (with a password or an email invitation), grant roles per branch and reset passwords. Parents get access from the parent page (portal invite)."
        actions={
          <Button asChild variant="ghost" size="sm">
            <Link href={`/settings/users?scope=${scope === "staff" ? "all" : "staff"}${q ? `&q=${encodeURIComponent(q)}` : ""}`}>
              {scope === "staff" ? "Show everyone" : "Staff only"}
            </Link>
          </Button>
        }
      />
      <div className="grid gap-6 xl:grid-cols-[1fr_24rem]">
        <Card className="gap-4 py-4">
          <CardContent className="px-4">
            <form role="search" className="flex gap-2">
              <input type="hidden" name="scope" value={scope} />
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input name="q" defaultValue={q} placeholder="Name or email" className="pl-9" aria-label="Search users" />
              </div>
              <Button type="submit" variant="secondary">
                Search
              </Button>
            </form>
          </CardContent>
          <ul className="divide-y">
            {users.length === 0 ? <li className="px-4 py-8 text-center text-sm text-muted-foreground">No users found.</li> : null}
            {users.map((u) => (
              <UserRow
                key={u.id}
                isSelf={u.id === user.id}
                branches={branches}
                user={{
                  id: u.id,
                  fullName: u.fullName,
                  email: u.email,
                  isActive: u.isActive,
                  teacherCode: u.teacherProfile?.employeeCode ?? null,
                  lastLoginAt: u.lastLoginAt?.toISOString() ?? null,
                  roles: u.roles.map((r) => ({ id: r.id, role: r.role, branchCode: r.branch?.code ?? null })),
                }}
              />
            ))}
          </ul>
        </Card>
        <Card className="h-fit">
          <CardHeader>
            <CardTitle>Add user</CardTitle>
          </CardHeader>
          <CardContent>
            <InviteStaffForm branches={branches} />
          </CardContent>
        </Card>
      </div>
    </>
  );
}
