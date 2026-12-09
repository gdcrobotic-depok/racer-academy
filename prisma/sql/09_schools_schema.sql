-- =============================================================================
-- 09 — Schools (B2B extracurricular): tables, enums, FKs.
-- Generated with prisma migrate diff from the 08 schema; additive only.
-- Policies, checks, accounts and grants live in 10_schools_ops.sql.
-- =============================================================================

-- CreateEnum
CREATE TYPE "SchoolLevel" AS ENUM ('PAUD_TK', 'SD', 'SMP', 'SMA_SMK', 'OTHER');

-- CreateEnum
CREATE TYPE "SchoolDealStage" AS ENUM ('NEW', 'CONTACTED', 'DEMO_SCHEDULED', 'DEMO_DONE', 'PROPOSAL', 'NEGOTIATION', 'WON', 'LOST');

-- CreateEnum
CREATE TYPE "SchoolActivityType" AS ENUM ('NOTE', 'CALL', 'MEETING', 'WHATSAPP', 'EMAIL', 'STAGE_CHANGE', 'DEMO', 'CONTRACT');

-- CreateEnum
CREATE TYPE "SchoolDemoStatus" AS ENUM ('SCHEDULED', 'DONE', 'CANCELLED', 'NO_SHOW');

-- CreateEnum
CREATE TYPE "SchoolDemoOutcome" AS ENUM ('INTERESTED', 'NEEDS_FOLLOW_UP', 'NOT_INTERESTED');

-- CreateEnum
CREATE TYPE "SchoolContractStatus" AS ENUM ('DRAFT', 'SENT', 'ACTIVE', 'COMPLETED', 'TERMINATED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "SchoolPricingModel" AS ENUM ('PER_STUDENT_MONTHLY', 'FLAT_PER_TERM');

-- CreateEnum
CREATE TYPE "SchoolInvoiceStatus" AS ENUM ('OPEN', 'PARTIALLY_PAID', 'PAID', 'VOID');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "JournalSource" ADD VALUE 'SCHOOL_INVOICE';
ALTER TYPE "JournalSource" ADD VALUE 'SCHOOL_PAYMENT';

-- AlterTable
ALTER TABLE "students" ADD COLUMN     "school_id" UUID;

-- AlterTable
ALTER TABLE "class_batches" ADD COLUMN     "school_contract_id" UUID;

-- AlterTable
ALTER TABLE "journal_entries" ADD COLUMN     "school_invoice_id" UUID,
ADD COLUMN     "school_payment_id" UUID;

-- CreateTable
CREATE TABLE "schools" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "branch_id" UUID NOT NULL,
    "code" VARCHAR(20) NOT NULL,
    "name" TEXT NOT NULL,
    "level" "SchoolLevel" NOT NULL DEFAULT 'SD',
    "address" TEXT,
    "city" TEXT,
    "phone" VARCHAR(20),
    "email" TEXT,
    "npwp" VARCHAR(30),
    "student_population" INTEGER,
    "owner_id" UUID,
    "room_id" UUID,
    "notes" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "schools_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "school_contacts" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "school_id" UUID NOT NULL,
    "full_name" TEXT NOT NULL,
    "position" TEXT,
    "phone" VARCHAR(20),
    "email" TEXT,
    "is_primary" BOOLEAN NOT NULL DEFAULT false,
    "is_billing" BOOLEAN NOT NULL DEFAULT false,
    "notes" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "school_contacts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "school_deals" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "school_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "stage" "SchoolDealStage" NOT NULL DEFAULT 'NEW',
    "course_id" UUID,
    "expected_students" INTEGER,
    "expected_value" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "expected_start_date" DATE,
    "owner_id" UUID,
    "next_step" TEXT,
    "next_follow_up_on" DATE,
    "lost_reason" TEXT,
    "stage_changed_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "won_at" TIMESTAMPTZ(6),
    "lost_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "school_deals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "school_activities" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "school_id" UUID NOT NULL,
    "deal_id" UUID,
    "type" "SchoolActivityType" NOT NULL,
    "summary" TEXT NOT NULL,
    "occurred_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actor_id" UUID,

    CONSTRAINT "school_activities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "school_demos" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "school_id" UUID NOT NULL,
    "deal_id" UUID,
    "branch_id" UUID NOT NULL,
    "scheduled_at" TIMESTAMPTZ(6) NOT NULL,
    "duration_minutes" SMALLINT NOT NULL DEFAULT 90,
    "teacher_id" UUID,
    "location" TEXT,
    "audience" TEXT,
    "expected_participants" INTEGER,
    "actual_participants" INTEGER,
    "kits_note" TEXT,
    "status" "SchoolDemoStatus" NOT NULL DEFAULT 'SCHEDULED',
    "outcome" "SchoolDemoOutcome",
    "feedback" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "school_demos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "school_contracts" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "number" VARCHAR(40) NOT NULL,
    "school_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "deal_id" UUID,
    "course_id" UUID NOT NULL,
    "teacher_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "academic_year" VARCHAR(20) NOT NULL,
    "term_label" TEXT,
    "start_date" DATE NOT NULL,
    "end_date" DATE NOT NULL,
    "pricing_model" "SchoolPricingModel" NOT NULL,
    "price_per_student" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "min_billed_students" INTEGER NOT NULL DEFAULT 0,
    "flat_fee" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "installments" SMALLINT NOT NULL DEFAULT 1,
    "tax_percent" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "payment_term_days" SMALLINT NOT NULL DEFAULT 14,
    "max_students" INTEGER NOT NULL DEFAULT 30,
    "planned_sessions" INTEGER,
    "weekly_schedule" JSONB NOT NULL,
    "location" TEXT,
    "notes" TEXT,
    "status" "SchoolContractStatus" NOT NULL DEFAULT 'DRAFT',
    "sent_at" TIMESTAMPTZ(6),
    "signed_at" DATE,
    "signed_by_name" TEXT,
    "activated_at" TIMESTAMPTZ(6),
    "ended_at" TIMESTAMPTZ(6),
    "end_reason" TEXT,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "school_contracts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "school_invoices" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "number" VARCHAR(40) NOT NULL,
    "school_id" UUID NOT NULL,
    "contract_id" UUID,
    "branch_id" UUID NOT NULL,
    "period_key" VARCHAR(10),
    "period_start" DATE,
    "period_end" DATE,
    "issue_date" DATE NOT NULL,
    "due_date" DATE NOT NULL,
    "description" TEXT NOT NULL,
    "subtotal" DECIMAL(18,2) NOT NULL,
    "tax_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "total" DECIMAL(18,2) NOT NULL,
    "amount_paid" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "status" "SchoolInvoiceStatus" NOT NULL DEFAULT 'OPEN',
    "notes" TEXT,
    "voided_at" TIMESTAMPTZ(6),
    "void_reason" TEXT,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "school_invoices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "school_invoice_lines" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "invoice_id" UUID NOT NULL,
    "description" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "unit_price" DECIMAL(18,2) NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "sort_order" SMALLINT NOT NULL DEFAULT 0,

    CONSTRAINT "school_invoice_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "school_payments" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "number" VARCHAR(40) NOT NULL,
    "school_id" UUID NOT NULL,
    "invoice_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "payment_date" DATE NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "withholding_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "deposit_account_id" UUID NOT NULL,
    "reference" VARCHAR(100),
    "notes" TEXT,
    "status" "FinanceDocStatus" NOT NULL DEFAULT 'POSTED',
    "voided_at" TIMESTAMPTZ(6),
    "void_reason" TEXT,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "school_payments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "schools_code_key" ON "schools"("code");

-- CreateIndex
CREATE UNIQUE INDEX "schools_room_id_key" ON "schools"("room_id");

-- CreateIndex
CREATE INDEX "schools_branch_id_is_active_idx" ON "schools"("branch_id", "is_active");

-- CreateIndex
CREATE INDEX "schools_name_idx" ON "schools"("name");

-- CreateIndex
CREATE INDEX "school_contacts_school_id_idx" ON "school_contacts"("school_id");

-- CreateIndex
CREATE INDEX "school_deals_school_id_idx" ON "school_deals"("school_id");

-- CreateIndex
CREATE INDEX "school_deals_stage_next_follow_up_on_idx" ON "school_deals"("stage", "next_follow_up_on");

-- CreateIndex
CREATE INDEX "school_activities_school_id_occurred_at_idx" ON "school_activities"("school_id", "occurred_at" DESC);

-- CreateIndex
CREATE INDEX "school_demos_branch_id_scheduled_at_idx" ON "school_demos"("branch_id", "scheduled_at");

-- CreateIndex
CREATE INDEX "school_demos_school_id_idx" ON "school_demos"("school_id");

-- CreateIndex
CREATE UNIQUE INDEX "school_contracts_number_key" ON "school_contracts"("number");

-- CreateIndex
CREATE INDEX "school_contracts_branch_id_status_idx" ON "school_contracts"("branch_id", "status");

-- CreateIndex
CREATE INDEX "school_contracts_school_id_idx" ON "school_contracts"("school_id");

-- CreateIndex
CREATE INDEX "school_contracts_status_end_date_idx" ON "school_contracts"("status", "end_date");

-- CreateIndex
CREATE UNIQUE INDEX "school_invoices_number_key" ON "school_invoices"("number");

-- CreateIndex
CREATE INDEX "school_invoices_branch_id_status_due_date_idx" ON "school_invoices"("branch_id", "status", "due_date");

-- CreateIndex
CREATE INDEX "school_invoices_school_id_idx" ON "school_invoices"("school_id");

-- CreateIndex
CREATE UNIQUE INDEX "school_invoices_contract_id_period_key_key" ON "school_invoices"("contract_id", "period_key");

-- CreateIndex
CREATE INDEX "school_invoice_lines_invoice_id_idx" ON "school_invoice_lines"("invoice_id");

-- CreateIndex
CREATE UNIQUE INDEX "school_payments_number_key" ON "school_payments"("number");

-- CreateIndex
CREATE INDEX "school_payments_branch_id_payment_date_idx" ON "school_payments"("branch_id", "payment_date");

-- CreateIndex
CREATE INDEX "school_payments_invoice_id_idx" ON "school_payments"("invoice_id");

-- CreateIndex
CREATE UNIQUE INDEX "class_batches_school_contract_id_key" ON "class_batches"("school_contract_id");

-- AddForeignKey
ALTER TABLE "students" ADD CONSTRAINT "students_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "class_batches" ADD CONSTRAINT "class_batches_school_contract_id_fkey" FOREIGN KEY ("school_contract_id") REFERENCES "school_contracts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_entries" ADD CONSTRAINT "journal_entries_school_invoice_id_fkey" FOREIGN KEY ("school_invoice_id") REFERENCES "school_invoices"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_entries" ADD CONSTRAINT "journal_entries_school_payment_id_fkey" FOREIGN KEY ("school_payment_id") REFERENCES "school_payments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "schools" ADD CONSTRAINT "schools_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "schools" ADD CONSTRAINT "schools_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "profiles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "schools" ADD CONSTRAINT "schools_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "rooms"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "school_contacts" ADD CONSTRAINT "school_contacts_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "school_deals" ADD CONSTRAINT "school_deals_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "school_deals" ADD CONSTRAINT "school_deals_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "school_deals" ADD CONSTRAINT "school_deals_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "profiles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "school_activities" ADD CONSTRAINT "school_activities_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "school_activities" ADD CONSTRAINT "school_activities_deal_id_fkey" FOREIGN KEY ("deal_id") REFERENCES "school_deals"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "school_activities" ADD CONSTRAINT "school_activities_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "profiles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "school_demos" ADD CONSTRAINT "school_demos_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "school_demos" ADD CONSTRAINT "school_demos_deal_id_fkey" FOREIGN KEY ("deal_id") REFERENCES "school_deals"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "school_demos" ADD CONSTRAINT "school_demos_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "school_demos" ADD CONSTRAINT "school_demos_teacher_id_fkey" FOREIGN KEY ("teacher_id") REFERENCES "teacher_profiles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "school_contracts" ADD CONSTRAINT "school_contracts_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "school_contracts" ADD CONSTRAINT "school_contracts_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "school_contracts" ADD CONSTRAINT "school_contracts_deal_id_fkey" FOREIGN KEY ("deal_id") REFERENCES "school_deals"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "school_contracts" ADD CONSTRAINT "school_contracts_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "school_contracts" ADD CONSTRAINT "school_contracts_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "profiles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "school_invoices" ADD CONSTRAINT "school_invoices_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "school_invoices" ADD CONSTRAINT "school_invoices_contract_id_fkey" FOREIGN KEY ("contract_id") REFERENCES "school_contracts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "school_invoices" ADD CONSTRAINT "school_invoices_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "school_invoices" ADD CONSTRAINT "school_invoices_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "profiles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "school_invoice_lines" ADD CONSTRAINT "school_invoice_lines_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "school_invoices"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "school_payments" ADD CONSTRAINT "school_payments_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "school_payments" ADD CONSTRAINT "school_payments_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "school_invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "school_payments" ADD CONSTRAINT "school_payments_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "school_payments" ADD CONSTRAINT "school_payments_deposit_account_id_fkey" FOREIGN KEY ("deposit_account_id") REFERENCES "accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "school_payments" ADD CONSTRAINT "school_payments_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "profiles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

