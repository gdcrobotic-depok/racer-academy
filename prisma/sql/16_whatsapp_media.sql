-- =============================================================================
-- 16 — WhatsApp photos, stickers, videos, voice notes and files. WA Engine keeps the
-- file; we store what it is so the chat can show it and fetch it on demand.
-- =============================================================================

-- AlterTable
ALTER TABLE "whatsapp_messages" ADD COLUMN     "media_filename" VARCHAR(255),
ADD COLUMN     "media_mime" VARCHAR(100),
ADD COLUMN     "media_size" INTEGER;
