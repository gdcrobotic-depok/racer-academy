/**
 * Sub-ledger arithmetic for A/R, A/P and cash management. Pure, whole rupiah — unit tested.
 */

// ── Aging ───────────────────────────────────────────────────────────────────────

export const AGING_BUCKETS = [
  { key: "current", label: "Not yet due" },
  { key: "1-30", label: "1–30 days" },
  { key: "31-60", label: "31–60 days" },
  { key: "61-90", label: "61–90 days" },
  { key: "90+", label: "Over 90 days" },
] as const;
export type AgingKey = (typeof AGING_BUCKETS)[number]["key"];

const DAY = 86_400_000;
const keyMs = (key: string) => Date.parse(`${key}T00:00:00Z`);

/** Whole days from `fromKey` to `toKey` (YYYY-MM-DD); negative when `toKey` is earlier. */
export function daysBetweenKeys(fromKey: string, toKey: string): number {
  return Math.round((keyMs(toKey) - keyMs(fromKey)) / DAY);
}

export function agingIndex(dueDateKey: string, todayKey: string): number {
  const days = daysBetweenKeys(dueDateKey, todayKey);
  return days <= 0 ? 0 : days <= 30 ? 1 : days <= 60 ? 2 : days <= 90 ? 3 : 4;
}

export interface AgingItem {
  partyId: string;
  partyName: string;
  documentId: string;
  number: string;
  dueDate: string;
  outstanding: number;
}

export interface AgingParty {
  partyId: string;
  partyName: string;
  buckets: number[];
  total: number;
  documents: (AgingItem & { daysPastDue: number; bucket: number })[];
}

/** Open documents → per-party bucket totals, largest balance first. */
export function buildAging(items: AgingItem[], todayKey: string) {
  const parties = new Map<string, AgingParty>();
  const totals = AGING_BUCKETS.map(() => 0);
  const counts = AGING_BUCKETS.map(() => 0);

  for (const item of items) {
    if (item.outstanding <= 0) continue;
    const bucket = agingIndex(item.dueDate, todayKey);
    const party = parties.get(item.partyId) ?? {
      partyId: item.partyId,
      partyName: item.partyName,
      buckets: AGING_BUCKETS.map(() => 0),
      total: 0,
      documents: [],
    };
    party.buckets[bucket]! += item.outstanding;
    party.total += item.outstanding;
    party.documents.push({ ...item, bucket, daysPastDue: Math.max(0, daysBetweenKeys(item.dueDate, todayKey)) });
    parties.set(item.partyId, party);
    totals[bucket]! += item.outstanding;
    counts[bucket]! += 1;
  }

  const list = [...parties.values()].sort((a, b) => b.total - a.total || a.partyName.localeCompare(b.partyName));
  for (const p of list) p.documents.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  return {
    parties: list,
    buckets: AGING_BUCKETS.map((b, i) => ({ ...b, amount: totals[i]!, count: counts[i]! })),
    total: totals.reduce((s, v) => s + v, 0),
  };
}

// ── Payment allocation ──────────────────────────────────────────────────────────

export interface OpenDocument {
  id: string;
  dueDate: string;
  outstanding: number;
}

/** Pays the oldest due documents first. Returns the allocations and anything left over. */
export function allocateOldestFirst(amount: number, open: OpenDocument[]) {
  let left = amount;
  const allocations: { id: string; amount: number }[] = [];
  const sorted = [...open].sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.id.localeCompare(b.id));
  for (const doc of sorted) {
    if (left <= 0) break;
    const take = Math.min(left, doc.outstanding);
    if (take <= 0) continue;
    allocations.push({ id: doc.id, amount: take });
    left -= take;
  }
  return { allocations, unallocated: left };
}

/** Problems with a hand-entered allocation (empty = valid). */
export function allocationErrors(total: number, allocations: { id: string; amount: number }[], open: OpenDocument[]): string[] {
  const errors: string[] = [];
  const byId = new Map(open.map((d) => [d.id, d]));
  const seen = new Set<string>();
  for (const a of allocations) {
    const doc = byId.get(a.id);
    if (!doc) errors.push(`Document ${a.id} is not open for this vendor`);
    else if (a.amount > doc.outstanding) errors.push(`Allocation exceeds the outstanding ${doc.outstanding} on ${a.id}`);
    if (a.amount <= 0) errors.push("Allocations must be above zero");
    if (seen.has(a.id)) errors.push(`Document ${a.id} is allocated twice`);
    seen.add(a.id);
  }
  const sum = allocations.reduce((s, a) => s + a.amount, 0);
  if (sum !== total) errors.push(`Allocations (${sum}) must equal the payment (${total})`);
  return errors;
}

/** Status of a bill (or invoice-like document) from its total and what has been settled. */
export function settlementStatus(total: number, settled: number): "OPEN" | "PARTIALLY_PAID" | "PAID" {
  if (settled >= total) return "PAID";
  return settled > 0 ? "PARTIALLY_PAID" : "OPEN";
}

// ── Statements (customer card / vendor statement) ───────────────────────────────

export interface StatementEntry {
  date: string;
  /** Increases what is owed (invoice / bill). */
  charge: number;
  /** Decreases it (payment, credit note, write-off…). */
  credit: number;
}

/** Sorted by date (stable), with a running balance. */
export function withRunningBalance<T extends StatementEntry>(entries: T[], opening = 0): (T & { balance: number })[] {
  let balance = opening;
  return entries
    .map((e, i) => ({ e, i }))
    .sort((a, b) => a.e.date.localeCompare(b.e.date) || a.i - b.i)
    .map(({ e }) => {
      balance += e.charge - e.credit;
      return { ...e, balance };
    });
}

// ── Bank reconciliation ─────────────────────────────────────────────────────────

export interface RecLine {
  id: string;
  date: string;
  /** + money in, − money out (GL: debit − credit on the bank account). */
  amount: number;
}

/**
 * Suggests one-to-one matches: same amount, closest date within `windowDays`.
 * Statement lines are processed in date order; each GL line is used once.
 */
export function suggestMatches(statement: RecLine[], ledger: RecLine[], windowDays = 7): { statementLineId: string; journalLineId: string }[] {
  const free = new Set(ledger.map((l) => l.id));
  const out: { statementLineId: string; journalLineId: string }[] = [];
  const sorted = [...statement].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  for (const s of sorted) {
    let best: RecLine | null = null;
    let bestDistance = Infinity;
    for (const g of ledger) {
      if (!free.has(g.id) || g.amount !== s.amount) continue;
      const distance = Math.abs(daysBetweenKeys(s.date, g.date));
      if (distance > windowDays) continue;
      if (distance < bestDistance || (distance === bestDistance && best && g.date < best.date)) {
        best = g;
        bestDistance = distance;
      }
    }
    if (best) {
      free.delete(best.id);
      out.push({ statementLineId: s.id, journalLineId: best.id });
    }
  }
  return out;
}

/**
 * Adjusted bank balance = statement closing + book items the bank hasn't processed yet
 * (deposits in transit, outstanding payments). It must equal the GL balance.
 */
export function reconciliationSummary(input: {
  statementClosing: number;
  glBalanceAtEnd: number;
  /** Signed amounts of GL lines in the period not matched to the statement. */
  unmatchedLedger: number[];
  unmatchedStatementLines: number;
}) {
  const inTransit = input.unmatchedLedger.reduce((s, v) => s + v, 0);
  const adjustedBankBalance = input.statementClosing + inTransit;
  const difference = input.glBalanceAtEnd - adjustedBankBalance;
  return {
    inTransit,
    adjustedBankBalance,
    difference,
    balanced: difference === 0 && input.unmatchedStatementLines === 0,
  };
}

/** Statement total check: opening + Σ lines should equal closing. */
export function statementDifference(opening: number, lines: number[], closing: number): number {
  return opening + lines.reduce((s, v) => s + v, 0) - closing;
}
