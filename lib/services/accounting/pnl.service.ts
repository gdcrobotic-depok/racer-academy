import "server-only";
import type { Db } from "@/lib/db/prisma";
import { MONTH_LABELS, type PnlView } from "@/lib/constants/finance";
import { addDaysToKey, addMonthsToKey } from "@/lib/utils/dates";
import { buildPnlTable, withChangeColumns, withTotalColumn, type PnlTable } from "./report-math";
import { loadAccounts, sumsByAccount } from "./reports.service";

/**
 * Profit & loss in four layouts, all built from the same per-account sums:
 *   single   — one period
 *   compare  — period vs the previous period of the same length vs the same dates last year
 *   monthly  — Jan..Dec of a year + total
 *   branch   — one column per branch + consolidated total
 */

export interface PnlRequest {
  view: PnlView;
  from: string;
  to: string;
  /** Monthly view. */
  year: number;
  /** undefined = every branch the caller may see. */
  branchIds?: string[];
  /** Branch view: the branches to lay out as columns (already scoped to the caller). */
  branches: { id: string; name: string }[];
}

export interface PnlResult {
  title: string;
  subtitle: string;
  table: PnlTable;
}

const days = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

export async function buildPnlView(db: Db, req: PnlRequest): Promise<PnlResult> {
  const accounts = await loadAccounts(db);
  const scope = { branchIds: req.branchIds };

  switch (req.view) {
    case "compare": {
      const span = days(req.from, req.to);
      const prevTo = addDaysToKey(req.from, -1);
      const prevFrom = addDaysToKey(prevTo, -span);
      const lyFrom = addMonthsToKey(req.from, -12);
      const lyTo = addMonthsToKey(req.to, -12);
      const columns = [
        { key: "current", label: `${req.from} – ${req.to}`, sums: await sumsByAccount(db, { ...scope, from: req.from, to: req.to }) },
        { key: "previous", label: `${prevFrom} – ${prevTo}`, sums: await sumsByAccount(db, { ...scope, from: prevFrom, to: prevTo }) },
        { key: "lastYear", label: `${lyFrom} – ${lyTo}`, sums: await sumsByAccount(db, { ...scope, from: lyFrom, to: lyTo }) },
      ];
      return {
        title: "Profit & loss — comparison",
        subtitle: "Change and % compare the period with the previous period of the same length.",
        table: withChangeColumns(buildPnlTable(accounts, columns), 0, 1),
      };
    }
    case "monthly": {
      const columns = [];
      for (let m = 0; m < 12; m++) {
        const start = `${req.year}-${String(m + 1).padStart(2, "0")}-01`;
        const end = addDaysToKey(addMonthsToKey(start, 1), -1);
        columns.push({ key: start.slice(0, 7), label: MONTH_LABELS[m]!, sums: await sumsByAccount(db, { ...scope, from: start, to: end }) });
      }
      return {
        title: `Profit & loss — ${req.year} by month`,
        subtitle: "Each column is one calendar month.",
        table: withTotalColumn(buildPnlTable(accounts, columns), `${req.year}`),
      };
    }
    case "branch": {
      const columns = [];
      for (const b of req.branches) {
        columns.push({ key: b.id, label: b.name, sums: await sumsByAccount(db, { branchIds: [b.id], from: req.from, to: req.to }) });
      }
      return {
        title: "Profit & loss — by branch",
        subtitle: `${req.from} – ${req.to}. The last column consolidates all branches shown.`,
        table: withTotalColumn(buildPnlTable(accounts, columns), "Consolidated"),
      };
    }
    default: {
      const sums = await sumsByAccount(db, { ...scope, from: req.from, to: req.to });
      return {
        title: "Profit & loss (Laba Rugi)",
        subtitle: `${req.from} – ${req.to}`,
        table: buildPnlTable(accounts, [{ key: "period", label: `${req.from} – ${req.to}`, sums }]),
      };
    }
  }
}
