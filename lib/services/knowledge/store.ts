import "server-only";
import { prisma } from "@/lib/db/prisma";
import type { SyncedEntry } from "./database-entries";

type KbSource = "MANUAL" | "DATABASE" | "WEBSITE" | "WHATSAPP";
type KbStatus = "ACTIVE" | "DRAFT" | "ARCHIVED";
import { contentHash, KB_CONTENT_MAX, KB_TITLE_MAX } from "./text";

export interface SyncCounts {
  created: number;
  updated: number;
  archived: number;
  unchanged: number;
}
export const emptyCounts = (): SyncCounts => ({ created: 0, updated: 0, archived: 0, unchanged: 0 });

/**
 * Writes the entries one sync produced (service connection; callers check permissions).
 * - new sourceRef → created with `newStatus` (WhatsApp entries start as DRAFT)
 * - entry staff edited → left alone (their edit wins over the source)
 * - same text → unchanged (an entry the sync archived earlier comes back ACTIVE)
 * - changed text → updated; its status is kept
 * - with `archiveMissing`, entries of this source the sync no longer produced are archived
 */
export async function applySyncedEntries(
  source: Exclude<KbSource, "MANUAL">,
  entries: SyncedEntry[],
  opts: { newStatus: KbStatus; archiveMissing: boolean },
): Promise<SyncCounts> {
  const counts = emptyCounts();
  const now = new Date();
  const seen = new Set<string>();

  for (const e of entries) {
    if (seen.has(e.sourceRef)) continue;
    seen.add(e.sourceRef);
    const title = e.title.trim().slice(0, KB_TITLE_MAX) || "(untitled)";
    const content = e.content.trim().slice(0, KB_CONTENT_MAX);
    const hash = contentHash(title, content);
    const existing = await prisma.knowledgeEntry.findUnique({
      where: { source_sourceRef: { source, sourceRef: e.sourceRef } },
      select: { id: true, staffEdited: true, contentHash: true, status: true, content: true },
    });

    if (!existing) {
      await prisma.knowledgeEntry.create({
        data: {
          source,
          sourceRef: e.sourceRef,
          sourceUrl: e.sourceUrl,
          branchId: e.branchId,
          title,
          content,
          contentHash: hash,
          status: opts.newStatus === "ACTIVE" && !content ? ("DRAFT" as const) : opts.newStatus,
          syncedAt: now,
        },
      });
      counts.created++;
      continue;
    }
    // Staff edits win; and a later pass that found no answer never wipes one found before.
    if (existing.staffEdited || (!content && existing.content.trim())) {
      counts.unchanged++;
      continue;
    }
    if (existing.contentHash === hash) {
      // Archived by an earlier sync because it had disappeared, and now it is back.
      const revive = existing.status === "ARCHIVED" && opts.archiveMissing && content;
      await prisma.knowledgeEntry.update({
        where: { id: existing.id },
        data: { syncedAt: now, ...(revive ? { status: "ACTIVE" as const } : {}) },
      });
      counts[revive ? "updated" : "unchanged"]++;
      continue;
    }
    await prisma.knowledgeEntry.update({
      where: { id: existing.id },
      data: {
        title,
        content,
        contentHash: hash,
        sourceUrl: e.sourceUrl,
        branchId: e.branchId,
        syncedAt: now,
        ...(existing.status === "ACTIVE" && !content ? { status: "DRAFT" as const } : {}),
        ...(existing.status === "ARCHIVED" && opts.archiveMissing && content ? { status: "ACTIVE" as const } : {}),
      },
    });
    counts.updated++;
  }

  if (opts.archiveMissing) {
    const res = await prisma.knowledgeEntry.updateMany({
      where: { source, staffEdited: false, status: { not: "ARCHIVED" }, sourceRef: { notIn: [...seen] } },
      data: { status: "ARCHIVED", syncedAt: now },
    });
    counts.archived = res.count;
  }
  return counts;
}
