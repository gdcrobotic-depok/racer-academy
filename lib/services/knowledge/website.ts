import "server-only";
import type { SyncedEntry } from "./database-entries";
import { chunkText, extractPageLinks, htmlToSections } from "./text";

/** The academy's own website, crawled into the knowledge base (same site only). */
export const KB_WEBSITE_URL = "https://racerrobotic.id/";
const MAX_PAGES = 30;
const FETCH_TIMEOUT_MS = 15_000;
const MAX_HTML_BYTES = 2_000_000;

async function fetchHtml(url: string): Promise<string | null> {
  const res = await fetch(url, {
    headers: { "user-agent": "RacerAcademy-KnowledgeBase/1.0 (+https://app.racerrobotic.id)", accept: "text/html" },
    redirect: "follow",
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    cache: "no-store",
  });
  if (!res.ok) return null;
  if (!(res.headers.get("content-type") ?? "").includes("html")) return null;
  // Redirected off the site: ignore.
  if (new URL(res.url).hostname.replace(/^www\./, "") !== new URL(KB_WEBSITE_URL).hostname) return null;
  const text = await res.text();
  return text.length > MAX_HTML_BYTES ? text.slice(0, MAX_HTML_BYTES) : text;
}

/** "Program | Racer Robotic Depok" → "Program"; the home page keeps its full title. */
function pageName(title: string, path: string): string {
  const parts = title.split(/\s+[|–—-]\s+/).filter(Boolean);
  if (path === "/" || path === "/index.html") return parts[0] ?? "Beranda";
  return parts[0] ?? path;
}

export interface CrawlResult {
  entries: SyncedEntry[];
  pages: string[];
  failed: string[];
}

/** Breadth-first crawl from the home page; one entry per page section (long ones chunked). */
export async function crawlWebsite(start = KB_WEBSITE_URL): Promise<CrawlResult> {
  const queue = [start];
  const visited = new Set<string>();
  const entries: SyncedEntry[] = [];
  const pages: string[] = [];
  const failed: string[] = [];

  while (queue.length && visited.size < MAX_PAGES) {
    const url = queue.shift()!;
    const key = url.replace(/\/index\.html$/, "/");
    if (visited.has(key)) continue;
    visited.add(key);

    let html: string | null = null;
    try {
      html = await fetchHtml(url);
    } catch {
      html = null;
    }
    if (!html) {
      failed.push(url);
      continue;
    }
    pages.push(url);
    for (const link of extractPageLinks(html, url)) {
      if (!visited.has(link.replace(/\/index\.html$/, "/"))) queue.push(link);
    }

    const path = new URL(url).pathname;
    const page = htmlToSections(html);
    const name = pageName(page.title, path);
    if (page.description) {
      entries.push({ sourceRef: `web:${path}#about`, title: `${name} (racerrobotic.id)`, content: page.description, branchId: null, sourceUrl: url });
    }
    page.sections.forEach((s, i) => {
      const chunks = chunkText(s.text);
      chunks.forEach((chunk, j) => {
        if (chunk.length < 40) return; // buttons, stray labels
        entries.push({
          sourceRef: `web:${path}#${i}${chunks.length > 1 ? `.${j}` : ""}`,
          title: `${name}: ${s.heading || "info"}${chunks.length > 1 ? ` (${j + 1})` : ""}`,
          content: chunk,
          branchId: null,
          sourceUrl: url,
        });
      });
    });
  }
  return { entries, pages, failed };
}
