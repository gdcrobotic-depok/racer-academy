import Link from "next/link";
import { AGING_BUCKETS, type AgingParty } from "@/lib/services/accounting/subledger-math";
import { formatIDR } from "@/lib/utils/money";
import { cn } from "@/lib/utils/cn";
import { Card } from "@/components/ui/card";

/** Aging by party (parent or vendor) with the open documents behind each total. */
export function AgingTable({
  parties,
  buckets,
  total,
  partyHref,
  documentHref,
  partyLabel,
}: {
  parties: AgingParty[];
  buckets: { key: string; label: string; amount: number; count: number }[];
  total: number;
  partyHref: (id: string) => string;
  documentHref: (id: string) => string;
  partyLabel: string;
}) {
  return (
    <>
      <div className="mb-4 grid gap-3 sm:grid-cols-3 xl:grid-cols-6">
        {buckets.map((b, i) => (
          <Card key={b.key} className={cn("gap-1 px-4 py-3", i >= 3 && b.amount > 0 && "border-destructive/40")}>
            <p className="text-xs text-muted-foreground">{b.label}</p>
            <p className="text-lg font-semibold tabular-nums">{formatIDR(b.amount)}</p>
            <p className="text-xs text-muted-foreground">{b.count} document(s)</p>
          </Card>
        ))}
        <Card className="gap-1 bg-muted/40 px-4 py-3">
          <p className="text-xs text-muted-foreground">Total outstanding</p>
          <p className="text-lg font-semibold tabular-nums">{formatIDR(total)}</p>
          <p className="text-xs text-muted-foreground">{parties.length} {partyLabel.toLowerCase()}(s)</p>
        </Card>
      </div>
      <Card className="overflow-x-auto py-0">
        <table className="w-full min-w-[48rem] text-sm">
          <thead>
            <tr className="border-b text-muted-foreground">
              <th className="px-4 py-2 text-left font-medium">{partyLabel}</th>
              {AGING_BUCKETS.map((b) => (
                <th key={b.key} className="px-3 py-2 text-right font-medium">
                  {b.label}
                </th>
              ))}
              <th className="px-4 py-2 text-right font-medium">Total</th>
            </tr>
          </thead>
          <tbody>
            {parties.length === 0 ? (
              <tr>
                <td colSpan={7} className="h-24 text-center text-muted-foreground">
                  Nothing outstanding.
                </td>
              </tr>
            ) : (
              parties.map((p) => (
                <tr key={p.partyId} className="border-b align-top last:border-0">
                  <td className="px-4 py-2">
                    <Link href={partyHref(p.partyId)} className="font-medium hover:underline">
                      {p.partyName}
                    </Link>
                    <details className="mt-1 text-xs text-muted-foreground">
                      <summary className="cursor-pointer">{p.documents.length} open document(s)</summary>
                      <ul className="mt-1 grid gap-0.5">
                        {p.documents.map((d) => (
                          <li key={d.documentId}>
                            <Link href={documentHref(d.documentId)} className="font-mono hover:underline">
                              {d.number}
                            </Link>{" "}
                            due {d.dueDate}
                            {d.daysPastDue ? ` · ${d.daysPastDue} days late` : ""} · {formatIDR(d.outstanding)}
                          </li>
                        ))}
                      </ul>
                    </details>
                  </td>
                  {p.buckets.map((v, i) => (
                    <td key={i} className={cn("px-3 py-2 text-right tabular-nums", v === 0 && "text-muted-foreground/50", i >= 3 && v > 0 && "text-destructive")}>
                      {v ? formatIDR(v) : "—"}
                    </td>
                  ))}
                  <td className="px-4 py-2 text-right font-medium tabular-nums">{formatIDR(p.total)}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </Card>
    </>
  );
}
