/**
 * Pure helpers for importing a bank statement exported as CSV (BCA, Mandiri, BRI and
 * friends all differ): delimiter detection, quoted fields, Indonesian/English number
 * formats, DB/CR suffixes and day-first dates. Used in the browser before upload.
 */

export function detectDelimiter(text: string): string {
  const sample = text.split(/\r?\n/).slice(0, 10).join("\n");
  const counts = [",", ";", "\t", "|"].map((d) => [d, sample.split(d).length] as const);
  return counts.sort((a, b) => b[1] - a[1])[0][0];
}

/** RFC-4180-ish CSV: quoted fields, doubled quotes, CRLF. Empty rows are dropped. */
export function parseCsv(text: string, delimiter = detectDelimiter(text)): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"' && field === "") quoted = true;
    else if (c === delimiter) {
      row.push(field.trim());
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field.trim());
      if (row.some((f) => f !== "")) rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  row.push(field.trim());
  if (row.some((f) => f !== "")) rows.push(row);
  return rows;
}

/**
 * Parses "1.234.567,00", "1,234,567.00", "-50000", "(50.000)", "50,000.00 DB" to whole rupiah.
 * DB / D / debit suffix (money out) makes it negative; CR makes it positive. null if unparseable.
 */
export function parseAmount(raw: string): number | null {
  let s = raw.trim().toUpperCase();
  if (!s) return null;
  let sign = 1;
  if (/\b(DB|D|DR|DEBIT)$/.test(s)) {
    sign = -1;
    s = s.replace(/\s*(DB|D|DR|DEBIT)$/, "");
  } else s = s.replace(/\s*(CR|C|K|KREDIT|CREDIT)$/, "");
  if (/^\(.*\)$/.test(s)) {
    sign = -sign;
    s = s.slice(1, -1);
  }
  if (s.startsWith("-")) {
    sign = -sign;
    s = s.slice(1);
  }
  s = s.replace(/^\+/, "").replace(/RP\.?|IDR|\s/g, "");
  if (!/^[\d.,]+$/.test(s)) return null;

  const lastDot = s.lastIndexOf(".");
  const lastComma = s.lastIndexOf(",");
  let decimalSep: "." | "," | null = null;
  if (lastDot >= 0 && lastComma >= 0) decimalSep = lastDot > lastComma ? "." : ",";
  else {
    const sep = lastDot >= 0 ? "." : lastComma >= 0 ? "," : null;
    // A single separator followed by 1–2 digits is a decimal point; 3 digits is a thousands group.
    if (sep && s.split(sep).length === 2 && s.length - s.lastIndexOf(sep) - 1 <= 2) decimalSep = sep;
  }
  let intPart = s;
  let frac = "";
  if (decimalSep) {
    const i = s.lastIndexOf(decimalSep);
    intPart = s.slice(0, i);
    frac = s.slice(i + 1);
  }
  intPart = intPart.replace(/[.,]/g, "");
  if (!intPart && !frac) return null;
  const value = Number(`${intPart || "0"}.${frac || "0"}`);
  return Number.isFinite(value) ? sign * Math.round(value) : null;
}

export type DateOrder = "DMY" | "YMD" | "MDY";

/** Parses a statement date to YYYY-MM-DD. Two-digit years are 20xx; a missing year uses `fallbackYear`. */
export function parseStatementDate(raw: string, order: DateOrder, fallbackYear?: number): string | null {
  const parts = raw.trim().split(/[\s/.-]+/).filter(Boolean);
  if (parts.length < 2) return null;
  let y: number;
  let m: number;
  let d: number;
  if (order === "YMD" || (parts[0].length === 4 && parts.length >= 3)) {
    [y, m, d] = parts.slice(0, 3).map(Number);
  } else {
    const [a, b, c] = parts.map(Number);
    [d, m] = order === "MDY" ? [b, a] : [a, b];
    y = c ?? fallbackYear ?? NaN;
  }
  if (y < 100) y += 2000;
  if (![y, m, d].every(Number.isInteger) || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCMonth() !== m - 1) return null;
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

export type ColumnMap = {
  date: number;
  description: number;
  reference?: number;
  /** Single signed column, or separate money-out / money-in columns. */
  amount?: number;
  debit?: number;
  credit?: number;
};

export type StatementLineDraft = { date: string; description: string; reference?: string; amount: number };

export function mapStatementRows(
  rows: string[][],
  map: ColumnMap,
  opts: { order: DateOrder; fallbackYear?: number },
): { lines: StatementLineDraft[]; skipped: { row: number; reason: string }[] } {
  const lines: StatementLineDraft[] = [];
  const skipped: { row: number; reason: string }[] = [];
  rows.forEach((r, i) => {
    const date = parseStatementDate(r[map.date] ?? "", opts.order, opts.fallbackYear);
    if (!date) return skipped.push({ row: i + 1, reason: "No valid date" });
    let amount: number | null;
    if (map.amount !== undefined) amount = parseAmount(r[map.amount] ?? "");
    else {
      const out = parseAmount(r[map.debit ?? -1] ?? "") ?? 0;
      const inn = parseAmount(r[map.credit ?? -1] ?? "") ?? 0;
      amount = Math.abs(inn) - Math.abs(out);
    }
    if (!amount) return skipped.push({ row: i + 1, reason: "No amount" });
    const description = (r[map.description] ?? "").replace(/\s+/g, " ").trim().slice(0, 300) || "(no description)";
    const reference = map.reference !== undefined ? (r[map.reference] ?? "").trim().slice(0, 100) || undefined : undefined;
    lines.push({ date, description, reference, amount });
  });
  return { lines, skipped };
}

/** Best-guess column roles from a header row (Indonesian and English bank exports). */
export function guessColumns(header: string[]): Partial<ColumnMap> {
  const find = (re: RegExp) => {
    const i = header.findIndex((h) => re.test(h.toLowerCase()));
    return i >= 0 ? i : undefined;
  };
  const debit = find(/^(debit|debet|db|mutasi debet|withdrawal|keluar)/);
  const credit = find(/^(credit|kredit|cr|mutasi kredit|deposit|masuk)/);
  return {
    date: find(/tanggal|tgl|date/),
    description: find(/keterangan|deskripsi|description|uraian|remark/),
    reference: find(/ref|no\.? ?transaksi/),
    amount: debit === undefined && credit === undefined ? find(/jumlah|amount|nominal|mutasi/) : undefined,
    debit,
    credit,
  };
}
