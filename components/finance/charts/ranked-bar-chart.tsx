"use client";

import { Bar, BarChart, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { compactIDR, fullIDR, type ChartTooltipProps } from "./chart-format";

export interface RankedItem {
  label: string;
  value: number;
  /** Optional second line in the tooltip, e.g. "12 invoices". */
  detail?: string;
}

function ItemTooltip({ active, payload }: ChartTooltipProps) {
  if (!active || !payload?.length) return null;
  const item = payload[0]!.payload as RankedItem;
  return (
    <div className="rounded-md border bg-[var(--viz-surface)] px-3 py-2 text-xs shadow-sm">
      <p className="font-medium text-[var(--viz-text-primary)]">{item.label}</p>
      <p className="tabular-nums text-[var(--viz-text-secondary)]">{fullIDR(item.value)}</p>
      {item.detail ? <p className="text-[var(--viz-text-muted)]">{item.detail}</p> : null}
    </div>
  );
}

/**
 * Single-series horizontal bars (revenue mix, receivables aging). One color, so no
 * legend — the card title names it. Values sit at the bar tips; keep `sort` false for
 * ordinal categories like aging buckets.
 */
export function RankedBarChart({ data, ariaLabel, sort = true }: { data: RankedItem[]; ariaLabel: string; sort?: boolean }) {
  const rows = (sort ? [...data].sort((a, b) => b.value - a.value) : data).filter((d) => sort === false || d.value > 0);
  if (rows.length === 0 || rows.every((r) => r.value === 0)) {
    return <p className="text-sm text-muted-foreground">Nothing to show for this period.</p>;
  }

  return (
    <div className="viz-root w-full" style={{ height: rows.length * 36 + 8 }} role="img" aria-label={ariaLabel}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} layout="vertical" margin={{ top: 4, right: 72, bottom: 4, left: 0 }} barCategoryGap={10}>
          <XAxis type="number" hide domain={[0, "dataMax"]} />
          <YAxis
            type="category"
            dataKey="label"
            width={140}
            tickLine={false}
            axisLine={{ stroke: "var(--viz-axis)" }}
            tick={{ fill: "var(--viz-text-secondary)", fontSize: 12 }}
          />
          <Tooltip content={ItemTooltip} cursor={{ fill: "var(--viz-grid)", opacity: 0.5 }} />
          <Bar dataKey="value" fill="var(--viz-series-1)" maxBarSize={20} radius={[0, 4, 4, 0]} isAnimationActive={false}>
            <LabelList dataKey="value" position="right" formatter={(v) => compactIDR(Number(v))} style={{ fill: "var(--viz-text-secondary)", fontSize: 11 }} />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
