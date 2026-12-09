-- =============================================================================
-- 11 — WhatsApp inbox (WA Engine): two-way message log, RLS, grants.
-- Additive only. Matches model WhatsAppMessage in schema.prisma.
-- =============================================================================

-- CreateEnum
CREATE TYPE "WhatsAppDirection" AS ENUM ('INBOUND', 'OUTBOUND');

-- CreateEnum
CREATE TYPE "WhatsAppSource" AS ENUM ('NOTIFICATION', 'STAFF', 'PROVIDER');

-- CreateTable
CREATE TABLE "whatsapp_messages" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "branch_id" UUID,
    "direction" "WhatsAppDirection" NOT NULL,
    "source" "WhatsAppSource" NOT NULL,
    "contact_phone" VARCHAR(20) NOT NULL,
    "contact_name" TEXT,
    "body" TEXT NOT NULL,
    "external_id" TEXT,
    "status" VARCHAR(30),
    "guardian_id" UUID,
    "student_id" UUID,
    "lead_id" UUID,
    "sent_by_id" UUID,
    "notification_job_id" UUID,
    "read_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "whatsapp_messages_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "whatsapp_messages_external_id_key" ON "whatsapp_messages"("external_id");

-- CreateIndex
CREATE UNIQUE INDEX "whatsapp_messages_notification_job_id_key" ON "whatsapp_messages"("notification_job_id");

-- CreateIndex
CREATE INDEX "whatsapp_messages_contact_phone_created_at_idx" ON "whatsapp_messages"("contact_phone", "created_at" DESC);

-- CreateIndex
CREATE INDEX "whatsapp_messages_branch_id_created_at_idx" ON "whatsapp_messages"("branch_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "whatsapp_messages_guardian_id_idx" ON "whatsapp_messages"("guardian_id");

-- AddForeignKey
ALTER TABLE "whatsapp_messages" ADD CONSTRAINT "whatsapp_messages_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "whatsapp_messages" ADD CONSTRAINT "whatsapp_messages_guardian_id_fkey" FOREIGN KEY ("guardian_id") REFERENCES "guardians"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "whatsapp_messages" ADD CONSTRAINT "whatsapp_messages_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "whatsapp_messages" ADD CONSTRAINT "whatsapp_messages_lead_id_fkey" FOREIGN KEY ("lead_id") REFERENCES "leads"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "whatsapp_messages" ADD CONSTRAINT "whatsapp_messages_sent_by_id_fkey" FOREIGN KEY ("sent_by_id") REFERENCES "profiles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- -----------------------------------------------------------------------------
-- Integrity
-- -----------------------------------------------------------------------------
alter table public.whatsapp_messages
  add constraint whatsapp_messages_source_chk check (
    (direction = 'INBOUND' and source = 'PROVIDER')
    or (direction = 'OUTBOUND' and source in ('NOTIFICATION', 'STAFF'))
  ),
  add constraint whatsapp_messages_body_chk check (char_length(body) <= 4096);

-- Unread badge per conversation.
create index whatsapp_messages_unread_idx on public.whatsapp_messages (contact_phone)
  where direction = 'INBOUND' and read_at is null;

-- -----------------------------------------------------------------------------
-- RLS: branch managers (and super admins) of the matched branch. A number that
-- matched nobody (branch_id null) is visible to every branch manager so new
-- prospects are not lost. Inbound and notification rows are written by the
-- service connection (cron / outbox worker), which bypasses RLS.
-- -----------------------------------------------------------------------------
alter table public.whatsapp_messages enable row level security;

create policy whatsapp_messages_manager_read on public.whatsapp_messages for select to authenticated
  using (
    branch_id = any ((select private.manager_branches())::uuid[])
    or (branch_id is null and (select private.has_any_role('{BRANCH_MANAGER}')))
  );

-- Staff replies typed in the Inbox.
create policy whatsapp_messages_manager_reply on public.whatsapp_messages for insert to authenticated
  with check (
    direction = 'OUTBOUND' and source = 'STAFF' and sent_by_id = (select auth.uid())
    and (
      branch_id = any ((select private.manager_branches())::uuid[])
      or (branch_id is null and (select private.has_any_role('{BRANCH_MANAGER}')))
    )
  );

-- Marking a conversation read.
create policy whatsapp_messages_manager_mark_read on public.whatsapp_messages for update to authenticated
  using (
    branch_id = any ((select private.manager_branches())::uuid[])
    or (branch_id is null and (select private.has_any_role('{BRANCH_MANAGER}')))
  )
  with check (
    branch_id = any ((select private.manager_branches())::uuid[])
    or (branch_id is null and (select private.has_any_role('{BRANCH_MANAGER}')))
  );

grant select, insert on public.whatsapp_messages to authenticated;
grant update (read_at) on public.whatsapp_messages to authenticated;
revoke all on public.whatsapp_messages from anon;
