import { createHash } from "node:crypto";

/**
 * Pure helpers for the knowledge base (no DB, no network) so they can be unit-tested:
 * HTML → sections, chunking, hashing, and the full-text query builder.
 */

export const KB_CONTENT_MAX = 12_000;
export const KB_TITLE_MAX = 300;

export const contentHash = (title: string, content: string) =>
  createHash("sha256").update(`${title}\u0000${content}`).digest("hex");

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—", hellip: "…", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“" };

export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const code = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

const squash = (s: string) =>
  s
    .replace(/[ \t\f\v ]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

export interface PageSection {
  heading: string;
  text: string;
}
export interface ParsedPage {
  title: string;
  description: string | null;
  sections: PageSection[];
}

/**
 * Turns a (static) web page into sections split at <h1>–<h3>. Scripts, styles, the
 * header/nav/footer chrome and forms are dropped; block elements become line breaks.
 */
export function htmlToSections(html: string): ParsedPage {
  const title = decodeEntities(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? "").replace(/\s+/g, " ").trim();
  const description =
    decodeEntities(/<meta[^>]+name=["']description["'][^>]*content=["']([^"']*)["']/i.exec(html)?.[1] ?? "").trim() || null;

  let body = /<body[^>]*>([\s\S]*)<\/body>/i.exec(html)?.[1] ?? html;
  body = body
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|svg|template|iframe|form)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<(header|nav|footer)\b[\s\S]*?<\/\1>/gi, " ");

  // Mark headings, then flatten the rest.
  body = body.replace(/<h([1-3])\b[^>]*>([\s\S]*?)<\/h\1>/gi, (_m, _l, inner: string) => {
    const text = inner.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    return text ? `\n\u0001${text}\u0002\n` : " ";
  });
  body = body
    .replace(/<li\b[^>]*>/gi, "\n- ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|section|article|li|ul|ol|h[4-6]|tr|table|blockquote|figure|figcaption|dd|dt|main|aside)>/gi, "\n")
    .replace(/<(td|th)\b[^>]*>/gi, " | ")
    .replace(/<[^>]+>/g, " ");
  body = decodeEntities(body);

  const sections: PageSection[] = [];
  let current: PageSection = { heading: "", text: "" };
  for (const part of body.split(/(\u0001[^\u0002]*\u0002)/)) {
    if (part.startsWith("\u0001")) {
      if (squash(current.text) || current.heading) sections.push({ heading: current.heading, text: squash(current.text) });
      current = { heading: decodeEntities(part.slice(1, -1)), text: "" };
    } else {
      current.text += part;
    }
  }
  sections.push({ heading: current.heading, text: squash(current.text) });

  // Lines like "- " left by empty list items, and headings without any text under them
  // are merged into the next section so a section title keeps its context.
  const cleaned: PageSection[] = [];
  let carry = "";
  for (const s of sections) {
    const text = s.text
      .split("\n")
      .filter((l) => l.replace(/^[-|\s]+$/, "").trim())
      .join("\n");
    if (!text) {
      if (s.heading) carry = carry ? `${carry} · ${s.heading}` : s.heading;
      continue;
    }
    cleaned.push({ heading: [carry, s.heading].filter(Boolean).join(" · "), text });
    carry = "";
  }
  return { title, description, sections: cleaned };
}

/** Splits long text at paragraph, then line, boundaries into pieces of at most `max` characters. */
export function chunkText(text: string, max = 1800): string[] {
  if (text.length <= max) return [text];
  const out: string[] = [];
  let buf = "";
  const push = () => {
    if (buf.trim()) out.push(buf.trim());
    buf = "";
  };
  for (const para of text.split(/\n{2,}|\n(?=- )/)) {
    const piece = para.length > max ? para.match(new RegExp(`[\\s\\S]{1,${max}}(?=\\s|$)|[\\s\\S]{1,${max}}`, "g")) ?? [para] : [para];
    for (const p of piece) {
      if (buf.length + p.length + 1 > max) push();
      buf += (buf ? "\n" : "") + p;
    }
  }
  push();
  return out;
}

/** Same-site page links (.html, or extension-less paths) found in a page, absolute, without #hash. */
export function extractPageLinks(html: string, pageUrl: string): string[] {
  const base = new URL(pageUrl);
  const found = new Set<string>();
  for (const m of html.matchAll(/<a\b[^>]*href=["']([^"'#]+)(?:#[^"']*)?["']/gi)) {
    let url: URL;
    try {
      url = new URL(decodeEntities(m[1]), base);
    } catch {
      continue;
    }
    if (url.hostname.replace(/^www\./, "") !== base.hostname.replace(/^www\./, "")) continue;
    if (!/^https?:$/.test(url.protocol)) continue;
    if (/\.(png|jpe?g|gif|webp|svg|ico|pdf|zip|css|js|mp4|webm|xml|json|txt)$/i.test(url.pathname)) continue;
    url.hash = "";
    url.search = "";
    found.add(url.toString());
  }
  return [...found];
}

/** Word list a search query is made of: lowercase letters/digits, 2+ chars, no duplicates. */
export function queryWords(query: string, max = 12): string[] {
  const words = query
    .toLowerCase()
    .normalize("NFKC")
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length >= 2 && !STOPWORDS.has(w));
  return [...new Set(words)].slice(0, max);
}

/**
 * Postgres to_tsquery text: every word as a prefix, OR-ed, so "berapa biaya kelas python"
 * still finds an entry that only says "biaya" and "Python". Words contain only letters
 * and digits (queryWords), so nothing here can break the tsquery syntax.
 */
export function toTsQuery(words: string[]): string | null {
  return words.length ? words.map((w) => `${w}:*`).join(" | ") : null;
}

// Common Indonesian / English filler words that would match almost every entry.
const STOPWORDS = new Set(
  (
    "yang dan di ke dari ini itu ada apa apakah untuk dengan atau juga saya kami kita anda bapak ibu kak mau ingin bisa " +
    "boleh tolong mohon terima kasih halo hai pagi siang sore malam min admin ya iya tidak gak nggak ga sudah belum " +
    "akan pada dalam oleh karena jadi kalau kalo gimana bagaimana berapa kapan dimana mana nya lah dong sih kah " +
    "the a an and or of to in for is are what how when where can do does i we you"
  ).split(" "),
);
