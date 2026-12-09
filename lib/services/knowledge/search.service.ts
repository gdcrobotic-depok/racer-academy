import "server-only";
import type { Db } from "@/lib/db/prisma";
import { Prisma } from "@/lib/generated/prisma/client";
import { queryWords, toTsQuery } from "./text";

export interface KnowledgeHit {
  id: string;
  title: string;
  content: string;
  source: "MANUAL" | "DATABASE" | "WEBSITE" | "WHATSAPP";
  sourceUrl: string | null;
  branchCode: string | null;
  rank: number;
}

/**
 * Searches ACTIVE knowledge entries for a question (Postgres full-text search with
 * Indonesian stemming, words OR-ed as prefixes and ranked). Entries of another branch
 * are never returned. If full-text search finds nothing, falls back to a plain
 * substring match so unusual words (brand names, typos of stems) still hit.
 * `track` counts the hits as used by the agent.
 */
export async function searchKnowledge(
  db: Db,
  query: string,
  opts: { branchId: string | null; limit?: number; track?: boolean },
): Promise<KnowledgeHit[]> {
  const words = queryWords(query);
  const tsq = toTsQuery(words);
  if (!tsq) return [];
  const limit = Math.min(Math.max(opts.limit ?? 5, 1), 20);
  const branchFilter = opts.branchId
    ? Prisma.sql`(e.branch_id is null or e.branch_id = ${opts.branchId}::uuid)`
    : Prisma.sql`e.branch_id is null`;

  let hits = await db.$queryRaw<KnowledgeHit[]>`
    select e.id, e.title, e.content, e.source::text as source, e.source_url as "sourceUrl", b.code as "branchCode",
           ts_rank_cd(to_tsvector('indonesian'::regconfig, e.title || ' ' || e.content), q) +
           ts_rank_cd(to_tsvector('indonesian'::regconfig, e.title), q) as rank
      from kb_entries e
      left join branches b on b.id = e.branch_id
      cross join to_tsquery('indonesian'::regconfig, ${tsq}) q
     where e.status = 'ACTIVE' and ${branchFilter}
       and to_tsvector('indonesian'::regconfig, e.title || ' ' || e.content) @@ q
     order by rank desc, e.source = 'MANUAL' desc, e.updated_at desc
     limit ${limit}::int`;

  if (hits.length === 0) {
    const likes = words.filter((w) => w.length >= 4).slice(0, 6);
    if (likes.length) {
      const anyWord = Prisma.join(
        likes.map((w) => Prisma.sql`(e.title || ' ' || e.content) ilike ${`%${w.replace(/[\\%_]/g, "\\$&")}%`}`),
        " or ",
      );
      hits = await db.$queryRaw<KnowledgeHit[]>`
        select e.id, e.title, e.content, e.source::text as source, e.source_url as "sourceUrl", b.code as "branchCode", 0::float8 as rank
          from kb_entries e
          left join branches b on b.id = e.branch_id
         where e.status = 'ACTIVE' and ${branchFilter} and (${anyWord})
         order by e.source = 'MANUAL' desc, e.updated_at desc
         limit ${limit}::int`;
    }
  }

  if (opts.track && hits.length) {
    await db.$executeRaw`
      update kb_entries set use_count = use_count + 1, last_used_at = now()
       where id = any(${hits.map((h) => h.id)}::uuid[])`;
  }
  return hits.map((h) => ({ ...h, rank: Number(h.rank) }));
}

const SOURCE_LABEL: Record<KnowledgeHit["source"], string> = {
  MANUAL: "staff",
  DATABASE: "system data",
  WEBSITE: "racerrobotic.id",
  WHATSAPP: "staff-approved WhatsApp answer",
};

/** Hits as text for a prompt: one block per entry with its source. */
export function formatKnowledgeHits(hits: KnowledgeHit[], maxChars = 2500): string {
  return hits
    .map(
      (h, i) =>
        `[${i + 1}] ${h.title}\n(source: ${SOURCE_LABEL[h.source]}${h.branchCode ? `, branch ${h.branchCode}` : ""}${h.sourceUrl ? `, ${h.sourceUrl}` : ""})\n${h.content.slice(0, maxChars)}`,
    )
    .join("\n\n");
}
