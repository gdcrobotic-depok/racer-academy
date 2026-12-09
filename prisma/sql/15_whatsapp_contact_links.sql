-- =============================================================================
-- 15 — One WhatsApp chat per customer: WhatsApp hides many senders behind a LID, so
-- their replies landed in another chat than our messages to their phone number.
-- wa_contact_links maps a LID to the real number; messages keep the original id.
-- =============================================================================

-- AlterTable
ALTER TABLE "whatsapp_messages" ADD COLUMN     "wa_chat_id" VARCHAR(20);

-- CreateTable
CREATE TABLE "wa_contact_links" (
    "chat_id" VARCHAR(20) NOT NULL,
    "phone" VARCHAR(20),
    "source" VARCHAR(20) NOT NULL,
    "linked_by_id" UUID,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "wa_contact_links_pkey" PRIMARY KEY ("chat_id")
);

create index whatsapp_messages_wa_chat_idx on public.whatsapp_messages (wa_chat_id) where wa_chat_id is not null;

-- LIDs that happened to look like a foreign phone number.
update public.whatsapp_messages m
   set contact_phone = 'lid:' || substr(contact_phone, 2)
 where contact_phone like '+%' and contact_phone not like '+62%'
   and guardian_id is null and student_id is null and lead_id is null
   and not exists (select 1 from public.whatsapp_messages o where o.contact_phone = m.contact_phone and o.direction = 'OUTBOUND');
update public.wa_agent_runs r
   set contact_phone = 'lid:' || substr(contact_phone, 2)
 where contact_phone like '+%'
   and exists (select 1 from public.whatsapp_messages m where m.contact_phone = 'lid:' || substr(r.contact_phone, 2));

-- Service connection only (server actions check permissions first).
alter table public.wa_contact_links enable row level security;
revoke all on public.wa_contact_links from anon, authenticated;
