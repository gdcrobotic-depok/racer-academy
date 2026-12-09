import Link from "next/link";
import { requirePagePermission } from "@/lib/auth/guards";
import { branchScope } from "@/lib/auth/permissions";
import { withRLS } from "@/lib/db/with-rls";
import { ACCOUNT_SUBTYPE_LABEL, ACCOUNT_TYPE_LABEL, ACCOUNT_TYPES } from "@/lib/constants/finance";
import { reportContext } from "@/lib/services/accounting/finance-page";
import { accountBalances } from "@/lib/services/accounting/reports.service";
import { AccountForm } from "@/components/finance/account-form";
import { Amount } from "@/components/finance/statement";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export const metadata = { title: "Chart of accounts" };

export default async function AccountsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requirePagePermission("finance:read");
  const ctx = reportContext(user, await searchParams);
  const accounts = await withRLS(user, (tx) => accountBalances(tx, { branchIds: ctx.branchIds, asOf: ctx.today }));
  const canEdit = branchScope(user.roles, "finance:write").all;
  const depth = (id: string | null, n = 0): number => {
    const parent = id ? accounts.find((a) => a.id === id) : undefined;
    return parent ? depth(parent.parentId, n + 1) : n;
  };

  return (
    <>
      <PageHeader title="Chart of accounts" description={`Balances as of ${ctx.today}. Accounts with a system key are used by posting rules.`} />
      <div className="grid gap-6 xl:grid-cols-[1fr_22rem]">
        <div className="grid content-start gap-6">
          {ACCOUNT_TYPES.map((type) => (
            <Card key={type}>
              <CardHeader>
                <CardTitle>{ACCOUNT_TYPE_LABEL[type]}</CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="divide-y text-sm">
                  {accounts
                    .filter((a) => a.type === type)
                    .map((a) => (
                      <li key={a.id} className="flex items-center justify-between gap-3 py-2" style={{ paddingLeft: `${depth(a.parentId) * 1.25}rem` }}>
                        <span className={a.isPostable ? "" : "font-semibold"}>
                          <span className="mr-2 font-mono text-xs text-muted-foreground">{a.code}</span>
                          {a.isPostable ? (
                            <Link href={`/finance/ledger?account=${a.id}&from=2000-01-01&to=${ctx.today}`} className="hover:underline">
                              {a.name}
                            </Link>
                          ) : (
                            a.name
                          )}
                          <span className="ml-2 text-xs text-muted-foreground">{ACCOUNT_SUBTYPE_LABEL[a.subtype]}</span>
                          {a.systemKey ? (
                            <Badge variant="outline" className="ml-2 font-mono text-[10px]">
                              {a.systemKey}
                            </Badge>
                          ) : null}
                          {!a.isActive ? (
                            <Badge variant="secondary" className="ml-2">
                              inactive
                            </Badge>
                          ) : null}
                        </span>
                        {a.isPostable ? <Amount value={a.balance} /> : null}
                      </li>
                    ))}
                </ul>
              </CardContent>
            </Card>
          ))}
        </div>
        {canEdit ? (
          <Card className="h-fit">
            <CardHeader>
              <CardTitle>Add account</CardTitle>
            </CardHeader>
            <CardContent>
              <AccountForm parents={accounts.filter((a) => !a.isPostable).map((a) => ({ id: a.id, label: `${a.code} · ${a.name}`, type: a.type }))} />
            </CardContent>
          </Card>
        ) : null}
      </div>
    </>
  );
}
