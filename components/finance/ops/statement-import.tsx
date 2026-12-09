"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Upload } from "lucide-react";
import { toast } from "sonner";
import { importBankStatementAction } from "@/lib/actions/finance-ops.actions";
import { guessColumns, mapStatementRows, parseAmount, parseCsv, type ColumnMap, type DateOrder } from "@/lib/services/accounting/statement-csv";
import { formatIDR } from "@/lib/utils/money";
import { Button } from "@/components/ui/button";
import { Field, fieldA11y } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";

type CashAccount = { id: string; label: string; branchId: string | null };

const NONE = "-1";

export function StatementImport({ accounts, branches, today }: { accounts: CashAccount[]; branches: { id: string; label: string }[]; today: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [cashAccountId, setCashAccountId] = useState(accounts[0]?.id ?? "");
  const account = accounts.find((a) => a.id === cashAccountId);
  const [branchId, setBranchId] = useState(branches.length === 1 ? branches[0].id : "");
  const effectiveBranch = account?.branchId ?? branchId;
  const [periodStart, setPeriodStart] = useState(`${today.slice(0, 7)}-01`);
  const [periodEnd, setPeriodEnd] = useState(today);
  const [opening, setOpening] = useState("");
  const [closing, setClosing] = useState("");
  const [rows, setRows] = useState<string[][]>([]);
  const [hasHeader, setHasHeader] = useState(true);
  const [order, setOrder] = useState<DateOrder>("DMY");
  const [map, setMap] = useState<Record<keyof ColumnMap, string>>({ date: NONE, description: NONE, reference: NONE, amount: NONE, debit: NONE, credit: NONE });

  const header = hasHeader ? rows[0] ?? [] : (rows[0] ?? []).map((_, i) => `Column ${i + 1}`);
  const body = hasHeader ? rows.slice(1) : rows;
  const columnMap: ColumnMap | null =
    map.date !== NONE && map.description !== NONE && (map.amount !== NONE || map.debit !== NONE || map.credit !== NONE)
      ? {
          date: Number(map.date),
          description: Number(map.description),
          reference: map.reference !== NONE ? Number(map.reference) : undefined,
          amount: map.amount !== NONE ? Number(map.amount) : undefined,
          debit: map.debit !== NONE ? Number(map.debit) : undefined,
          credit: map.credit !== NONE ? Number(map.credit) : undefined,
        }
      : null;
  const mapped = useMemo(
    () => (columnMap ? mapStatementRows(body, columnMap, { order, fallbackYear: Number(periodEnd.slice(0, 4)) }) : { lines: [], skipped: [] }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rows, hasHeader, order, periodEnd, JSON.stringify(map)],
  );
  const outside = mapped.lines.filter((l) => l.date < periodStart || l.date > periodEnd).length;
  const openingN = parseAmount(opening) ?? 0;
  const closingN = parseAmount(closing);
  const net = mapped.lines.reduce((s, l) => s + l.amount, 0);
  const difference = closingN === null ? null : openingN + net - closingN;

  async function onFile(file: File) {
    const text = await file.text();
    const parsed = parseCsv(text);
    setRows(parsed);
    const guess = guessColumns(parsed[0] ?? []);
    const looksLikeHeader = Object.values(guess).some((v) => v !== undefined);
    setHasHeader(looksLikeHeader);
    setMap({
      date: String(guess.date ?? NONE),
      description: String(guess.description ?? NONE),
      reference: String(guess.reference ?? NONE),
      amount: String(guess.amount ?? NONE),
      debit: String(guess.debit ?? NONE),
      credit: String(guess.credit ?? NONE),
    });
  }

  const columnSelect = (key: keyof ColumnMap, label: string, optional = true) => (
    <Field label={label} htmlFor={`col-${key}`}>
      <NativeSelect {...fieldA11y(`col-${key}`)} value={map[key]} onChange={(e) => setMap((m) => ({ ...m, [key]: e.target.value }))}>
        <option value={NONE}>{optional ? "—" : "Choose…"}</option>
        {header.map((h, i) => (
          <option key={i} value={String(i)}>
            {h || `Column ${i + 1}`}
          </option>
        ))}
      </NativeSelect>
    </Field>
  );

  return (
    <div className="grid gap-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Bank / cash account" htmlFor="st-account">
          <NativeSelect {...fieldA11y("st-account")} value={cashAccountId} onChange={(e) => setCashAccountId(e.target.value)}>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.label}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label="Branch" htmlFor="st-branch">
          <NativeSelect {...fieldA11y("st-branch")} value={effectiveBranch} disabled={!!account?.branchId} onChange={(e) => setBranchId(e.target.value)}>
            <option value="">Choose…</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.label}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label="Period start" htmlFor="st-start">
          <Input type="date" {...fieldA11y("st-start")} value={periodStart} onChange={(e) => setPeriodStart(e.target.value)} />
        </Field>
        <Field label="Period end" htmlFor="st-end">
          <Input type="date" {...fieldA11y("st-end")} value={periodEnd} onChange={(e) => setPeriodEnd(e.target.value)} />
        </Field>
        <Field label="Opening balance (Rp)" htmlFor="st-open">
          <Input inputMode="decimal" {...fieldA11y("st-open")} value={opening} onChange={(e) => setOpening(e.target.value)} placeholder="Saldo awal" />
        </Field>
        <Field label="Closing balance (Rp)" htmlFor="st-close">
          <Input inputMode="decimal" {...fieldA11y("st-close")} value={closing} onChange={(e) => setClosing(e.target.value)} placeholder="Saldo akhir" />
        </Field>
      </div>

      <Field label="Statement CSV" htmlFor="st-file" hint="Export the mutation list from internet banking as CSV.">
        <Input
          type="file"
          accept=".csv,text/csv,text/plain"
          {...fieldA11y("st-file")}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void onFile(f);
          }}
        />
      </Field>

      {rows.length > 0 ? (
        <>
          <div className="flex flex-wrap items-center gap-4 text-sm">
            <label className="flex items-center gap-2">
              <input type="checkbox" className="size-4 accent-[var(--primary)]" checked={hasHeader} onChange={(e) => setHasHeader(e.target.checked)} /> First row is a header
            </label>
            <label className="flex items-center gap-2">
              Date format
              <NativeSelect value={order} onChange={(e) => setOrder(e.target.value as DateOrder)} className="w-36">
                <option value="DMY">DD/MM/YYYY</option>
                <option value="YMD">YYYY-MM-DD</option>
                <option value="MDY">MM/DD/YYYY</option>
              </NativeSelect>
            </label>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            {columnSelect("date", "Date column", false)}
            {columnSelect("description", "Description column", false)}
            {columnSelect("reference", "Reference column")}
            {columnSelect("amount", "Signed amount column")}
            {columnSelect("debit", "Money out (debit) column")}
            {columnSelect("credit", "Money in (credit) column")}
          </div>
          <p className="text-xs text-muted-foreground">Use either one signed amount column, or the separate debit/credit columns. Values ending in DB are treated as money out.</p>

          {mapped.lines.length > 0 ? (
            <div className="overflow-x-auto rounded-md border">
              <table className="w-full text-sm">
                <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2">Date</th>
                    <th className="px-3 py-2">Description</th>
                    <th className="px-3 py-2 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {mapped.lines.slice(0, 8).map((l, i) => (
                    <tr key={i} className="border-t">
                      <td className="px-3 py-1.5 whitespace-nowrap">{l.date}</td>
                      <td className="px-3 py-1.5">{l.description}</td>
                      <td className={`px-3 py-1.5 text-right tabular-nums ${l.amount < 0 ? "text-destructive" : ""}`}>{formatIDR(l.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {mapped.lines.length > 8 ? <p className="border-t px-3 py-1.5 text-xs text-muted-foreground">…and {mapped.lines.length - 8} more</p> : null}
            </div>
          ) : null}

          <div className="grid gap-1 rounded-md bg-muted/40 p-3 text-sm">
            <span>
              {mapped.lines.length} transaction(s), net <b className="tabular-nums">{formatIDR(net)}</b>
              {mapped.skipped.length ? ` · ${mapped.skipped.length} row(s) skipped (no date or amount)` : ""}
            </span>
            {outside ? <span className="text-destructive">{outside} transaction(s) fall outside the statement period. Adjust the period.</span> : null}
            {difference !== null ? (
              <span className={difference === 0 ? "text-emerald-700 dark:text-emerald-400" : "text-destructive"}>
                Opening + transactions − closing = {formatIDR(difference)} {difference === 0 ? "✓ the statement adds up" : "(check the balances or missing rows)"}
              </span>
            ) : null}
          </div>
        </>
      ) : null}

      <div className="flex justify-end">
        <Button
          disabled={pending || mapped.lines.length === 0 || !effectiveBranch || closingN === null || outside > 0}
          onClick={() =>
            startTransition(async () => {
              const result = await importBankStatementAction({
                cashAccountId,
                branchId: effectiveBranch,
                periodStart,
                periodEnd,
                openingBalance: openingN,
                closingBalance: closingN ?? 0,
                lines: mapped.lines,
              });
              if (!result.ok) {
                toast.error(result.error.message);
                return;
              }
              toast.success(`Imported. ${result.data.matched} line(s) matched automatically.`);
              router.push(`/finance/cash/reconciliation/${result.data.id}`);
            })
          }
        >
          {pending ? <Loader2 className="animate-spin" /> : <Upload />} Import statement
        </Button>
      </div>
    </div>
  );
}
