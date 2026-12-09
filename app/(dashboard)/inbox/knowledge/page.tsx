import Link from "next/link";
import { requirePagePermission } from "@/lib/auth/guards";
import { withRLS } from "@/lib/db/with-rls";
import { env } from "@/lib/env";
import type { Prisma } from "@/lib/generated/prisma/client";
import { KB_WEBSITE_URL } from "@/lib/services/knowledge/website";
import { kbQuerySchema } from "@/lib/validations/knowledge";
import { PageHeader } from "@/components/layout/page-header";
import { KbAskBox } from "@/components/knowledge/kb-ask-box";
import { KbEntryList, type KbEntryRow } from "@/components/knowledge/kb-entry-list";
import { KbSyncPanel, type KbSourceCard } from "@/components/knowledge/kb-sync-panel";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";

export const metadata = { title: "Knowledge base" };

const LIST_LIMIT = 300;

export default async function KnowledgeBasePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requirePagePermission("settings:manage");
  const query = kbQuerySchema.parse(await searchParams);

  const where: Prisma.KnowledgeEntryWhereInput = {
    ...(query.source ? { source: query.source } : {}),
    ...(query.status ? { status: query.status } : {}),
    ...(query.q
      ? {
          OR: [
            { title: { contains: query.q, mode: "insensitive" as const } },
            { content: { contains: query.q, mode: "insensitive" as const } },
          ],
        }
      : {}),
  };

  const { entries, total, groups, lastRuns, settings, branches } = await withRLS(user, async (tx) => ({
    entries: await tx.knowledgeEntry.findMany({
      where,
      orderBy: [{ updatedAt: "desc" }],
      take: LIST_LIMIT,
      select: {
        id: true,
        title: true,
        content: true,
        source: true,
        status: true,
        branchId: true,
        sourceUrl: true,
        staffEdited: true,
        useCount: true,
        lastUsedAt: true,
        updatedAt: true,
        updatedBy: { select: { fullName: true } },
      },
    }),
    total: await tx.knowledgeEntry.count({ where }),
    groups: await tx.knowledgeEntry.groupBy({ by: ["source", "status"], _count: { _all: true } }),
    lastRuns: await Promise.all(
      (["DATABASE", "WEBSITE", "WHATSAPP"] as const).map((source) =>
        tx.knowledgeSyncRun.findFirst({
          where: { source },
          orderBy: { startedAt: "desc" },
          select: { source: true, status: true, startedAt: true, finishedAt: true, created: true, updated: true, archived: true, message: true },
        }),
      ),
    ),
    settings: await tx.waAgentSettings.findUnique({ where: { id: 1 }, select: { kbAutoSync: true, kbAutoMineWhatsapp: true } }),
    branches: await tx.branch.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  }));

  const count = (source: string, status?: string) =>
    groups.filter((g) => g.source === source && (!status || g.status === status)).reduce((n, g) => n + g._count._all, 0);

  const cards: KbSourceCard[] = [
    {
      source: "MANUAL",
      label: "Manual",
      description: "Written and edited by staff. Wins over the other sources.",
      active: count("MANUAL", "ACTIVE"),
      drafts: count("MANUAL", "DRAFT"),
      lastRun: null,
    },
    {
      source: "DATABASE",
      label: "Racer Academy data",
      description: "Branches, programs, ages, modules, price plans and the free trial, from this system.",
      active: count("DATABASE", "ACTIVE"),
      drafts: count("DATABASE", "DRAFT"),
      lastRun: lastRuns[0],
    },
    {
      source: "WEBSITE",
      label: "racerrobotic.id",
      description: `Pages of ${KB_WEBSITE_URL.replace(/^https:\/\//, "").replace(/\/$/, "")}, one entry per section.`,
      active: count("WEBSITE", "ACTIVE"),
      drafts: count("WEBSITE", "DRAFT"),
      lastRun: lastRuns[1],
    },
    {
      source: "WHATSAPP",
      label: "WhatsApp chats",
      description: "AI lists the questions families ask, with the answer staff gave. Drafts until you review them.",
      active: count("WHATSAPP", "ACTIVE"),
      drafts: count("WHATSAPP", "DRAFT"),
      lastRun: lastRuns[2],
      disabledReason: env.ANTHROPIC_API_KEY ? undefined : "ANTHROPIC_API_KEY is not set",
    },
  ];

  // Drafts first (they need review), then active by use, archived last.
  const STATUS_RANK = { DRAFT: 0, ACTIVE: 1, ARCHIVED: 2 } as const;
  entries.sort((a, b) => STATUS_RANK[a.status] - STATUS_RANK[b.status] || b.useCount - a.useCount);
  const rows: KbEntryRow[] = entries.map((e) => ({
    ...e,
    updatedBy: e.updatedBy?.fullName ?? null,
    lastUsedAt: e.lastUsedAt?.toISOString() ?? null,
    updatedAt: e.updatedAt.toISOString(),
  }));
  const filtered = Boolean(query.q || query.source || query.status);

  return (
    <>
      <PageHeader
        title="Knowledge base"
        description="Everything the WhatsApp AI may tell leads and parents. Only active entries are used; the agent finds the ones that match each question and the Supervisor checks the reply against them."
      />
      <div className="grid max-w-5xl gap-4">
        <KbSyncPanel cards={cards} autoSync={settings?.kbAutoSync ?? true} autoMineWhatsapp={settings?.kbAutoMineWhatsapp ?? false} />

        <Card>
          <CardHeader>
            <CardTitle>Try a question</CardTitle>
            <CardDescription>See which entries the agent would find and the reply it could write from them. Nothing is sent.</CardDescription>
          </CardHeader>
          <CardContent>
            <KbAskBox branches={branches} disabled={!env.ANTHROPIC_API_KEY} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Entries</CardTitle>
            <CardDescription>
              {filtered ? `${total.toLocaleString("id-ID")} matching` : `${total.toLocaleString("id-ID")} in total`}
              {total > LIST_LIMIT ? ` · showing the first ${LIST_LIMIT}` : ""}
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4">
            <form className="flex flex-wrap items-end gap-2" action="/inbox/knowledge">
              <div className="min-w-48 flex-1">
                <Input name="q" defaultValue={query.q ?? ""} placeholder="Search title or text" aria-label="Search" />
              </div>
              <div className="w-44">
                <NativeSelect name="source" defaultValue={query.source ?? ""} aria-label="Source">
                  <option value="">All sources</option>
                  <option value="MANUAL">Manual</option>
                  <option value="DATABASE">Racer Academy data</option>
                  <option value="WEBSITE">Website</option>
                  <option value="WHATSAPP">WhatsApp</option>
                </NativeSelect>
              </div>
              <div className="w-40">
                <NativeSelect name="status" defaultValue={query.status ?? ""} aria-label="Status">
                  <option value="">Any status</option>
                  <option value="ACTIVE">Active</option>
                  <option value="DRAFT">Needs review</option>
                  <option value="ARCHIVED">Archived</option>
                </NativeSelect>
              </div>
              <Button type="submit" variant="outline">
                Filter
              </Button>
              {filtered ? (
                <Link href="/inbox/knowledge" className="px-2 text-sm underline">
                  Clear
                </Link>
              ) : null}
            </form>
            <KbEntryList entries={rows} branches={branches} />
          </CardContent>
        </Card>
      </div>
    </>
  );
}
