"use client";

import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { compactIDR, fullIDR, longMonth, shortMonth, type ChartTooltipProps } from "@/components/finance/charts/chart-format";

export interface SchoolMonthPoint {
  month: string;
  invoiced: number;
  collected: number;
}

const SERIES = [
  { key: "invoiced", label: "Invoiced", color: "var(--viz-series-1)" },
  { key: "collected", label: "Collected", color: "var(--viz-series-2)" },
] as const;

function MonthTooltip({ active, payload, label }: ChartTooltipProps) {
  if (!active || !payload?.length) return null;
  const point = payload[0]!.payload as SchoolMonthPoint;
  return (
    <div className="rounded-md border bg-[var(--viz-surface)] px-3 py-2 text-xs shadow-sm">
      <p className="mb-1 font-medium text-[var(--viz-text-primary)]">{longMonth(String(label))}</p>
      {SERIES.map((s) => (
        <p key={s.key} className="flex items-center justify-between gap-4 text-[var(--viz-text-secondary)]">
          <span className="flex items-center gap-1.5">
            <span className="size-2 rounded-sm" style={{ background: s.color }} aria-hidden />
            {s.label}
          </span>
          <span className="tabular-nums text-[var(--viz-text-primary)]">{fullIDR(point[s.key])}</span>
        </p>
      ))}
    </div>
  );
}

/** School-programme billing per month: invoiced vs collected, one IDR axis, legend + table view. */
export function SchoolRevenueChart({ data }: { data: SchoolMonthPoint[] }) {
  return (
    <div className="viz-root grid gap-3">
      <ul className="flex flex-wrap gap-4 text-xs text-[var(--viz-text-secondary)]" aria-label="Legend">
        {SERIES.map((s) => (
          <li key={s.key} className="flex items-center gap-1.5">
            <span className="size-2.5 rounded-sm" style={{ background: s.color }} aria-hidden />
            {s.label}
          </li>
        ))}
      </ul>
      <div className="h-60 w-full" role="img" aria-label="School programme invoiced and collected per month">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} barGap={2} barCategoryGap="28%" margin={{ top: 8, right: 4, bottom: 0, left: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--viz-grid)" strokeWidth={1} />
            <XAxis dataKey="month" tickFormatter={shortMonth} tickLine={false} axisLine={{ stroke: "var(--viz-axis)" }} tick={{ fill: "var(--viz-text-muted)", fontSize: 11 }} />
            <YAxis tickFormatter={compactIDR} tickLine={false} axisLine={false} width={48} tick={{ fill: "var(--viz-text-muted)", fontSize: 11 }} />
            <Tooltip content={MonthTooltip} cursor={{ fill: "var(--viz-grid)", opacity: 0.5 }} />
            {SERIES.map((s) => (
              <Bar key={s.key} dataKey={s.key} name={s.label} fill={s.color} maxBarSize={24} radius={[4, 4, 0, 0]} isAnimationActive={false} />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
      <details className="text-xs text-[var(--viz-text-secondary)]">
        <summary className="cursor-pointer">Show as table</summary>
        <table className="mt-2 w-full tabular-nums">
          <thead>
            <tr className="text-left">
              <th className="py-1 font-medium">Month</th>
              <th className="py-1 text-right font-medium">Invoiced</th>
              <th className="py-1 text-right font-medium">Collected</th>
            </tr>
          </thead>
          <tbody>
            {data.map((d) => (
              <tr key={d.month} className="border-t">
                <td className="py-1">{longMonth(d.month)}</td>
                <td className="py-1 text-right">{fullIDR(d.invoiced)}</td>
                <td className="py-1 text-right">{fullIDR(d.collected)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}
