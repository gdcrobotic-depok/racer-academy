/** Pure rules for recognising who is behind a hidden WhatsApp id. Unit-tested. */
import { isValidPhone, toE164 } from "@/lib/utils/phone";

const TITLES = new Set(["ayah", "bunda", "ibu", "bapak", "bpk", "pak", "bu", "mama", "papa", "mom", "dad", "kak"]);

/** "ayah/bunda Rio  Anugrah 😊" → "rio anugrah" */
export function normalizeName(name: string): string {
  return name
    .normalize("NFKD")
    .toLowerCase()
    .split(/[^\p{L}]+/u)
    .filter((w) => w && !TITLES.has(w))
    .join(" ");
}

/** WhatsApp shows unsaved contacts as "+62 857-1555-9386": the number itself. */
export function phoneFromName(name: string): string | null {
  const t = name.trim();
  return /^\+62[\d\s-]{8,}$/.test(t) && isValidPhone(t) ? toE164(t) : null;
}

/**
 * The one customer whose full name equals the WhatsApp name. Needs at least two words
 * and exactly one phone: display names are chosen by the sender, so anything weaker is
 * only offered to staff as a suggestion.
 */
export function uniqueNameMatch(name: string, people: { name: string; phone: string }[]): string | null {
  const wanted = normalizeName(name);
  if (wanted.split(" ").length < 2 || wanted.length < 8) return null;
  const phones = new Set(people.filter((p) => normalizeName(p.name) === wanted).map((p) => p.phone));
  return phones.size === 1 ? [...phones][0] : null;
}

/**
 * WA Engine sometimes reports a message under the sender's hidden id and later (or for
 * their next message) under their real number. Pairs each hidden id we stored with the
 * number WA Engine now reports for the same message; a hidden id that maps to more
 * than one number is left alone.
 */
export function numbersForHiddenIds(pairs: { storedId: string | null; reported: string }[]): Map<string, string> {
  const seen = new Map<string, Set<string>>();
  for (const { storedId, reported } of pairs) {
    if (!storedId?.startsWith("lid:") || reported.startsWith("lid:")) continue;
    if (!seen.has(storedId)) seen.set(storedId, new Set());
    seen.get(storedId)!.add(reported);
  }
  return new Map([...seen].filter(([, phones]) => phones.size === 1).map(([id, phones]) => [id, [...phones][0]]));
}
