-- =============================================================================
-- 17 — AI knowledge base for the WhatsApp agent. Additive only.
-- Entries come from four sources: staff (MANUAL), Racer Academy data (DATABASE),
-- racerrobotic.id (WEBSITE) and AI-distilled WhatsApp chats (WHATSAPP, drafts).
-- The old wa_knowledge FAQ is copied in as MANUAL entries and left unused
-- (drop it in a later migration once this version runs everywhere).
-- =============================================================================

-- CreateEnum
CREATE TYPE "KbSource" AS ENUM ('MANUAL', 'DATABASE', 'WEBSITE', 'WHATSAPP');

-- CreateEnum
CREATE TYPE "KbStatus" AS ENUM ('ACTIVE', 'DRAFT', 'ARCHIVED');

-- AlterTable
ALTER TABLE "wa_agent_settings" ADD COLUMN     "kb_auto_sync" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "kb_auto_mine_whatsapp" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "kb_entries" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "branch_id" UUID,
    "source" "KbSource" NOT NULL,
    "source_ref" VARCHAR(300),
    "source_url" TEXT,
    "title" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "status" "KbStatus" NOT NULL DEFAULT 'ACTIVE',
    "staff_edited" BOOLEAN NOT NULL DEFAULT false,
    "content_hash" VARCHAR(64),
    "use_count" INTEGER NOT NULL DEFAULT 0,
    "last_used_at" TIMESTAMPTZ(6),
    "synced_at" TIMESTAMPTZ(6),
    "updated_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "kb_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "kb_sync_runs" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "source" "KbSource" NOT NULL,
    "status" VARCHAR(10) NOT NULL,
    "created" INTEGER NOT NULL DEFAULT 0,
    "updated" INTEGER NOT NULL DEFAULT 0,
    "archived" INTEGER NOT NULL DEFAULT 0,
    "unchanged" INTEGER NOT NULL DEFAULT 0,
    "message" TEXT,
    "input_tokens" INTEGER NOT NULL DEFAULT 0,
    "output_tokens" INTEGER NOT NULL DEFAULT 0,
    "triggered_by_id" UUID,
    "started_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMPTZ(6),

    CONSTRAINT "kb_sync_runs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "kb_entries_status_source_idx" ON "kb_entries"("status", "source");

-- CreateIndex
CREATE UNIQUE INDEX "kb_entries_source_source_ref_key" ON "kb_entries"("source", "source_ref");

-- CreateIndex
CREATE INDEX "kb_sync_runs_source_started_at_idx" ON "kb_sync_runs"("source", "started_at" DESC);

-- AddForeignKey
ALTER TABLE "kb_entries" ADD CONSTRAINT "kb_entries_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "kb_entries" ADD CONSTRAINT "kb_entries_updated_by_id_fkey" FOREIGN KEY ("updated_by_id") REFERENCES "profiles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "kb_sync_runs" ADD CONSTRAINT "kb_sync_runs_triggered_by_id_fkey" FOREIGN KEY ("triggered_by_id") REFERENCES "profiles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- -----------------------------------------------------------------------------
-- Integrity and search
-- -----------------------------------------------------------------------------
alter table public.kb_entries
  add constraint kb_entries_size_chk check (
    char_length(title) between 1 and 300
    and char_length(content) <= 12000
    and (status <> 'ACTIVE' or char_length(btrim(content)) >= 1)
  ),
  add constraint kb_entries_source_ref_chk check ((source = 'MANUAL') = (source_ref is null));

-- Full-text search, Indonesian stemming ("biayanya" finds "biaya"). Queries must use
-- exactly this expression (lib/services/knowledge/search.service.ts).
create index kb_entries_search_idx on public.kb_entries
  using gin (to_tsvector('indonesian'::regconfig, title || ' ' || content));

-- Old FAQ rows become manual entries.
insert into public.kb_entries (branch_id, source, title, content, status, created_at, updated_at)
select branch_id, 'MANUAL', left(title, 300), left(content, 12000),
       case when is_active then 'ACTIVE'::"KbStatus" else 'ARCHIVED'::"KbStatus" end,
       created_at, updated_at
  from public.wa_knowledge;

-- -----------------------------------------------------------------------------
-- RLS: readable by branch managers (global entries + their branches), editable by
-- super admins. Syncs run on the service connection after a permission check.
-- -----------------------------------------------------------------------------
alter table public.kb_entries enable row level security;
alter table public.kb_sync_runs enable row level security;

create policy kb_entries_manager_read on public.kb_entries for select to authenticated
  using (
    branch_id is null and (select private.has_any_role('{BRANCH_MANAGER}'))
    or branch_id = any ((select private.manager_branches())::uuid[])
  );
create policy kb_entries_admin on public.kb_entries for all to authenticated
  using ((select private.is_super_admin())) with check ((select private.is_super_admin()));

create policy kb_sync_runs_manager_read on public.kb_sync_runs for select to authenticated
  using ((select private.has_any_role('{BRANCH_MANAGER}')));

grant select, insert, update, delete on public.kb_entries to authenticated;
grant select on public.kb_sync_runs to authenticated;
grant update (kb_auto_sync, kb_auto_mine_whatsapp) on public.wa_agent_settings to authenticated;
revoke all on public.kb_entries, public.kb_sync_runs from anon;
