import Link from "next/link";
import type { PnlTable } from "@/lib/services/accounting/report-math";
import { cn } from "@/lib/utils/cn";
import { Amount } from "./statement";

/** Multi-column P&L. Account rows link to the ledger (for the period of the first column). */
export function PnlTableView({ table, ledgerQuery }: { table: PnlTable; ledgerQuery?: string }) {
  const wide = table.columns.length > 3;
  return (
    <div className="overflow-x-auto">
      <table className={cn("w-full text-sm", wide && "min-w-[56rem]")}>
        <thead>
          <tr className="border-b">
            <th className="sticky left-0 bg-card py-2 pr-2 text-left font-medium text-muted-foreground">Account</th>
            {table.columns.map((c) => (
              <th key={c.key} className="px-2 py-2 text-right font-medium whitespace-nowrap text-muted-foreground">
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.map((r, i) => (
            <tr
              key={`${r.kind}-${r.accountId ?? r.label}-${i}`}
              className={cn(
                r.kind === "line" && "border-b border-dashed",
                r.kind === "subtotal" && "border-t",
                (r.kind === "total" || r.kind === "grand") && "border-t-2",
                r.kind === "grand" && "bg-muted/50",
              )}
            >
              <td
                className={cn(
                  "sticky left-0 bg-card py-1.5 pr-2",
                  r.kind === "grand" && "bg-muted/50",
                  r.kind === "section" && "pt-5 text-xs font-semibold tracking-wide text-muted-foreground uppercase",
                  r.kind === "line" && "pl-4",
                  r.kind === "subtotal" && "pl-4 font-medium",
                  (r.kind === "total" || r.kind === "grand") && "py-2.5 font-semibold",
                )}
              >
                {r.kind === "line" && ledgerQuery ? (
                  <Link href={`/finance/ledger?account=${r.accountId}&${ledgerQuery}`} className="hover:underline">
                    <span className="mr-2 font-mono text-xs text-muted-foreground">{r.code}</span>
                    {r.label}
                  </Link>
                ) : (
                  <>
                    {r.code ? <span className="mr-2 font-mono text-xs text-muted-foreground">{r.code}</span> : null}
                    {r.label}
                  </>
                )}
              </td>
              {r.values.map((v, j) => (
                <td key={j} className="px-2 py-1.5 text-right whitespace-nowrap">
                  {v === null ? null : table.columns[j]!.format === "percent" ? (
                    <span className={cn("tabular-nums", v < 0 && "text-destructive")}>{(v * 100).toFixed(1)}%</span>
                  ) : (
                    <Amount value={v} strong={r.kind !== "line"} />
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
