import "server-only";
import { prisma } from "@/lib/db/prisma";
import { env } from "@/lib/env";
import { AppError } from "@/lib/utils/errors";
import { buildDatabaseEntries, type DbSnapshot } from "./database-entries";
import { applySyncedEntries, emptyCounts, type SyncCounts } from "./store";
import { crawlWebsite } from "./website";
import { mineWhatsAppChats } from "./whatsapp-miner";

export type SyncSource = "DATABASE" | "WEBSITE" | "WHATSAPP";
export const SYNC_SOURCES: SyncSource[] = ["DATABASE", "WEBSITE", "WHATSAPP"];

const STALE_RUN_MINUTES = 20;

async function loadDatabaseSnapshot(): Promise<DbSnapshot> {
  const [branches, courses] = await Promise.all([
    prisma.branch.findMany({
      where: { isActive: true },
      orderBy: { name: "asc" },
      select: { id: true, code: true, name: true, address: true, city: true, phone: true, email: true },
    }),
    prisma.course.findMany({
      where: { isActive: true },
      orderBy: [{ track: "asc" }, { level: "asc" }],
      select: {
        code: true,
        name: true,
        description: true,
        track: true,
        level: true,
        minAge: true,
        maxAge: true,
        sessionDurationMinutes: true,
        totalSessions: true,
        isTrialAvailable: true,
        requiredKitType: { select: { name: true } },
        modules: { orderBy: { sortOrder: "asc" }, select: { title: true } },
        billingPlans: {
          where: { isActive: true, OR: [{ branchId: null }, { branch: { isActive: true } }] },
          orderBy: { price: "asc" },
          select: {
            name: true,
            cycle: true,
            price: true,
            sessionsIncluded: true,
            termMonths: true,
            registrationFee: true,
            branch: { select: { code: true } },
          },
        },
      },
    }),
  ]);
  return {
    branches,
    courses: courses.map((c) => ({
      code: c.code,
      name: c.name,
      description: c.description,
      track: c.track,
      level: c.level,
      minAge: c.minAge,
      maxAge: c.maxAge,
      sessionDurationMinutes: c.sessionDurationMinutes,
      totalSessions: c.totalSessions,
      isTrialAvailable: c.isTrialAvailable,
      kitName: c.requiredKitType?.name ?? null,
      modules: c.modules.map((m) => m.title),
      plans: c.billingPlans.map((p) => ({
        name: p.name,
        cycle: p.cycle,
        price: p.price.toString(),
        sessionsIncluded: p.sessionsIncluded,
        termMonths: p.termMonths,
        registrationFee: p.registrationFee.toString(),
        branchCode: p.branch?.code ?? null,
      })),
    })),
    freeTrialUrl: new URL("/free-trial", env.APP_URL).toString(),
  };
}

interface SourceResult {
  counts: SyncCounts;
  message: string;
  inputTokens?: number;
  outputTokens?: number;
}

async function syncSource(source: SyncSource): Promise<SourceResult> {
  if (source === "DATABASE") {
    const entries = buildDatabaseEntries(await loadDatabaseSnapshot());
    const counts = await applySyncedEntries("DATABASE", entries, { newStatus: "ACTIVE", archiveMissing: true });
    return { counts, message: `${entries.length} entries from branches, programs and price plans.` };
  }

  if (source === "WEBSITE") {
    const crawl = await crawlWebsite();
    if (crawl.pages.length === 0) throw new Error(`racerrobotic.id could not be read (${crawl.failed.slice(0, 3).join(", ") || "no pages"}).`);
    // Archive what disappeared only after a complete crawl, so one failed page doesn't archive its entries.
    const counts = await applySyncedEntries("WEBSITE", crawl.entries, { newStatus: "ACTIVE", archiveMissing: crawl.failed.length === 0 });
    return {
      counts,
      message: `${crawl.pages.length} pages, ${crawl.entries.length} sections.${crawl.failed.length ? ` Could not read: ${crawl.failed.slice(0, 5).join(", ")}.` : ""}`,
    };
  }

  if (!env.ANTHROPIC_API_KEY) throw new Error("ANTHROPIC_API_KEY is not set.");
  const last = await prisma.knowledgeSyncRun.findFirst({
    where: { source: "WHATSAPP", status: "SUCCESS" },
    orderBy: { startedAt: "desc" },
    select: { startedAt: true },
  });
  const mined = await mineWhatsAppChats(last?.startedAt ?? null);
  const counts = mined.entries.length
    ? await applySyncedEntries("WHATSAPP", mined.entries, { newStatus: "DRAFT", archiveMissing: false })
    : emptyCounts();
  return {
    counts,
    message: mined.chats ? `${mined.chats} chats read, ${mined.entries.length} questions found. New ones wait for review.` : "No new chats since the last run.",
    inputTokens: mined.usage.input,
    outputTokens: mined.usage.output,
  };
}

/** Records a RUNNING sync (or refuses if one of this source is still running). Callers check permissions. */
export async function beginKnowledgeSync(source: SyncSource, actorId: string | null): Promise<string> {
  const stale = new Date(Date.now() - STALE_RUN_MINUTES * 60_000);
  // A run that never finished (process restarted mid-sync) is closed so it doesn't block forever.
  await prisma.knowledgeSyncRun.updateMany({
    where: { source, status: "RUNNING", startedAt: { lte: stale } },
    data: { status: "FAILED", message: "Interrupted (server restarted?).", finishedAt: new Date() },
  });
  const busy = await prisma.knowledgeSyncRun.findFirst({ where: { source, status: "RUNNING" }, select: { id: true } });
  if (busy) throw new AppError("CONFLICT", "This sync is already running. Try again in a few minutes.");
  const run = await prisma.knowledgeSyncRun.create({ data: { source, status: "RUNNING", triggeredById: actorId }, select: { id: true } });
  return run.id;
}

/** Runs one sync and records it in kb_sync_runs. Callers check permissions. */
export async function runKnowledgeSync(source: SyncSource, actorId: string | null) {
  return finishKnowledgeSync(await beginKnowledgeSync(source, actorId), source);
}

/** Does the work of a sync started with beginKnowledgeSync (may take minutes for WhatsApp). */
export async function finishKnowledgeSync(runId: string, source: SyncSource) {
  const run = { id: runId };
  try {
    const result = await syncSource(source);
    await prisma.knowledgeSyncRun.update({
      where: { id: run.id },
      data: {
        status: "SUCCESS",
        ...result.counts,
        message: result.message.slice(0, 2000),
        inputTokens: result.inputTokens ?? 0,
        outputTokens: result.outputTokens ?? 0,
        finishedAt: new Date(),
      },
    });
    return { source, ...result.counts, message: result.message };
  } catch (error) {
    console.error(`[knowledge-sync] ${source}`, error);
    await prisma.knowledgeSyncRun.update({
      where: { id: run.id },
      data: { status: "FAILED", message: (error as Error).message.slice(0, 2000), finishedAt: new Date() },
    });
    throw error;
  }
}

/** Nightly cron: database + website (if enabled), WhatsApp mining (if enabled). */
export async function runNightlyKnowledgeSync() {
  const settings = await prisma.waAgentSettings.findUnique({ where: { id: 1 }, select: { kbAutoSync: true, kbAutoMineWhatsapp: true } });
  const sources: SyncSource[] = [
    ...(settings?.kbAutoSync ?? true ? (["DATABASE", "WEBSITE"] as const) : []),
    ...(settings?.kbAutoMineWhatsapp && env.ANTHROPIC_API_KEY ? (["WHATSAPP"] as const) : []),
  ];
  const results: unknown[] = [];
  for (const source of sources) {
    try {
      results.push(await runKnowledgeSync(source, null));
    } catch (error) {
      results.push({ source, error: (error as Error).message });
    }
  }
  return { sources, results };
}
