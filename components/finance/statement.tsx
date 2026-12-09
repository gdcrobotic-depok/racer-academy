import Link from "next/link";
import type { Section } from "@/lib/services/accounting/report-math";
import { formatIDR } from "@/lib/utils/money";
import { cn } from "@/lib/utils/cn";

/** Negative amounts in parentheses, the accounting convention. */
export function Amount({ value, strong }: { value: number; strong?: boolean }) {
  return (
    <span className={cn("tabular-nums", strong && "font-semibold", value < 0 && "text-destructive")}>
      {value < 0 ? `(${formatIDR(-value)})` : formatIDR(value)}
    </span>
  );
}

/** One statement section: account rows (linked to the ledger) and a subtotal. */
export function StatementSection({
  section,
  ledgerQuery,
  hideEmpty = false,
}: {
  section: Section;
  /** e.g. "from=2026-10-01&to=2026-10-31" — appended to ledger links. */
  ledgerQuery: string;
  hideEmpty?: boolean;
}) {
  if (hideEmpty && section.lines.length === 0) return null;
  return (
    <tbody>
      <tr>
        <th colSpan={2} className="pt-5 pb-1 text-left text-xs font-semibold tracking-wide text-muted-foreground uppercase">
          {section.label}
        </th>
      </tr>
      {section.lines.length === 0 ? (
        <tr>
          <td className="py-1.5 pl-4 text-sm text-muted-foreground" colSpan={2}>
            —
          </td>
        </tr>
      ) : (
        section.lines.map((l) => (
          <tr key={l.accountId} className="border-b border-dashed last:border-0">
            <td className="py-1.5 pl-4 text-sm">
              <Link href={`/finance/ledger?account=${l.accountId}&${ledgerQuery}`} className="hover:underline">
                <span className="mr-2 font-mono text-xs text-muted-foreground">{l.code}</span>
                {l.name}
              </Link>
            </td>
            <td className="py-1.5 text-right text-sm">
              <Amount value={l.amount} />
            </td>
          </tr>
        ))
      )}
      <tr className="border-t">
        <td className="py-2 pl-4 text-sm font-medium">Total {section.label.toLowerCase()}</td>
        <td className="py-2 text-right text-sm">
          <Amount value={section.total} strong />
        </td>
      </tr>
    </tbody>
  );
}

export function TotalRow({ label, value, emphasis }: { label: string; value: number; emphasis?: boolean }) {
  return (
    <tbody>
      <tr className={cn("border-t-2", emphasis && "bg-muted/50")}>
        <td className={cn("py-2.5 pl-2 text-sm font-semibold", emphasis && "text-base")}>{label}</td>
        <td className={cn("py-2.5 pr-2 text-right", emphasis && "text-base")}>
          <Amount value={value} strong />
        </td>
      </tr>
    </tbody>
  );
}
