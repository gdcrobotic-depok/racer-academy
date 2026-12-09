-- =============================================================================
-- 12 — WhatsApp delivery status: WA Engine reports sent / failed after the send
-- call returns, so failed sends keep the provider's reason.
-- =============================================================================

-- AlterTable
ALTER TABLE "whatsapp_messages" ADD COLUMN     "error_message" TEXT;

-- Rows the status sync still has to look at.
create index whatsapp_messages_pending_status_idx on public.whatsapp_messages (external_id)
  where direction = 'OUTBOUND' and status in ('queued', 'sending');
