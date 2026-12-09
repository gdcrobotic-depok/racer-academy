-- =============================================================================
-- 13 — WhatsApp AI agent: run log, FAQ knowledge base, settings. Additive only.
-- The new WhatsAppSource value is used by constraints in 14 (own transaction).
-- =============================================================================

-- AlterEnum
ALTER TYPE "WhatsAppSource" ADD VALUE 'AGENT';

-- CreateEnum
CREATE TYPE "WaAgentRunStatus" AS ENUM ('PENDING_APPROVAL', 'AUTO_SENT', 'APPROVED_SENT', 'REJECTED', 'ESCALATED', 'NO_REPLY', 'SUPERSEDED', 'FAILED');

-- AlterTable
ALTER TABLE "whatsapp_messages" ADD COLUMN     "agent_run_id" UUID;

-- CreateTable
CREATE TABLE "wa_agent_runs" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "branch_id" UUID,
    "contact_phone" VARCHAR(20) NOT NULL,
    "trigger_at" TIMESTAMPTZ(6) NOT NULL,
    "role" VARCHAR(20),
    "status" "WaAgentRunStatus" NOT NULL,
    "triage" JSONB,
    "draft_body" TEXT,
    "supervisor_decision" VARCHAR(20),
    "supervisor_reason" TEXT,
    "risk_level" VARCHAR(10),
    "pending_actions" JSONB,
    "action_log" JSONB,
    "error" TEXT,
    "input_tokens" INTEGER NOT NULL DEFAULT 0,
    "output_tokens" INTEGER NOT NULL DEFAULT 0,
    "decided_by_id" UUID,
    "decided_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "wa_agent_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wa_knowledge" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "branch_id" UUID,
    "title" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "wa_knowledge_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wa_agent_settings" (
    "id" SMALLINT NOT NULL DEFAULT 1,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "autopilot" BOOLEAN NOT NULL DEFAULT false,
    "extra_instructions" TEXT,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "wa_agent_settings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "wa_agent_runs_contact_phone_created_at_idx" ON "wa_agent_runs"("contact_phone", "created_at" DESC);

-- CreateIndex
CREATE INDEX "wa_agent_runs_status_created_at_idx" ON "wa_agent_runs"("status", "created_at" DESC);

-- AddForeignKey
ALTER TABLE "whatsapp_messages" ADD CONSTRAINT "whatsapp_messages_agent_run_id_fkey" FOREIGN KEY ("agent_run_id") REFERENCES "wa_agent_runs"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wa_agent_runs" ADD CONSTRAINT "wa_agent_runs_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wa_agent_runs" ADD CONSTRAINT "wa_agent_runs_decided_by_id_fkey" FOREIGN KEY ("decided_by_id") REFERENCES "profiles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wa_knowledge" ADD CONSTRAINT "wa_knowledge_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE CASCADE ON UPDATE CASCADE;
