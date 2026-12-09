-- RACER Academy — A/P, A/R adjustments, cash management: tables and enum values.
-- Generated with: prisma migrate diff --from-schema <previous> --to-schema prisma/schema.prisma --script
-- Enum values are added here and used only from 08_finance_ops.sql (a separate transaction).

-- CreateEnum
CREATE TYPE "BillStatus" AS ENUM ('DRAFT', 'OPEN', 'PARTIALLY_PAID', 'PAID', 'VOID');

-- CreateEnum
CREATE TYPE "FinanceDocStatus" AS ENUM ('POSTED', 'VOID');

-- CreateEnum
CREATE TYPE "ArAdjustmentKind" AS ENUM ('CREDIT_NOTE', 'WRITE_OFF', 'CREDIT_APPLICATION', 'CREDIT_REFUND');

-- CreateEnum
CREATE TYPE "CashAccountKind" AS ENUM ('CASH', 'PETTY_CASH', 'BANK', 'GATEWAY');

-- CreateEnum
CREATE TYPE "BankStatementStatus" AS ENUM ('OPEN', 'RECONCILED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "JournalSource" ADD VALUE 'BILL';
ALTER TYPE "JournalSource" ADD VALUE 'BILL_PAYMENT';
ALTER TYPE "JournalSource" ADD VALUE 'CREDIT_NOTE';
ALTER TYPE "JournalSource" ADD VALUE 'WRITE_OFF';
ALTER TYPE "JournalSource" ADD VALUE 'CUSTOMER_CREDIT';
ALTER TYPE "JournalSource" ADD VALUE 'CASH_TRANSFER';
ALTER TYPE "JournalSource" ADD VALUE 'BANK_ADJUSTMENT';

-- AlterTable
ALTER TABLE "invoices" ADD COLUMN     "credited_amount" DECIMAL(18,2) NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "journal_entries" ADD COLUMN     "ar_adjustment_id" UUID,
ADD COLUMN     "bank_line_id" UUID,
ADD COLUMN     "bill_id" UUID,
ADD COLUMN     "bill_payment_id" UUID,
ADD COLUMN     "cash_transfer_id" UUID;

-- CreateTable
CREATE TABLE "vendors" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "code" VARCHAR(20) NOT NULL,
    "name" TEXT NOT NULL,
    "tax_id" VARCHAR(30),
    "email" TEXT,
    "phone" VARCHAR(20),
    "address" TEXT,
    "bank_name" TEXT,
    "bank_account_no" VARCHAR(40),
    "bank_account_name" TEXT,
    "payment_term_days" SMALLINT NOT NULL DEFAULT 30,
    "default_account_id" UUID,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "vendors_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bills" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "number" VARCHAR(40) NOT NULL,
    "branch_id" UUID NOT NULL,
    "vendor_id" UUID NOT NULL,
    "vendor_invoice_no" VARCHAR(60),
    "bill_date" DATE NOT NULL,
    "due_date" DATE NOT NULL,
    "status" "BillStatus" NOT NULL DEFAULT 'DRAFT',
    "subtotal" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "tax_total" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "total" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "amount_paid" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "notes" TEXT,
    "created_by_id" UUID NOT NULL,
    "approved_by_id" UUID,
    "approved_at" TIMESTAMPTZ(6),
    "voided_at" TIMESTAMPTZ(6),
    "void_reason" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "bills_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bill_lines" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "bill_id" UUID NOT NULL,
    "line_no" SMALLINT NOT NULL,
    "account_id" UUID NOT NULL,
    "description" TEXT NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,

    CONSTRAINT "bill_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bill_payments" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "number" VARCHAR(40) NOT NULL,
    "branch_id" UUID NOT NULL,
    "vendor_id" UUID NOT NULL,
    "payment_date" DATE NOT NULL,
    "payment_account_id" UUID NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "reference" VARCHAR(100),
    "notes" TEXT,
    "status" "FinanceDocStatus" NOT NULL DEFAULT 'POSTED',
    "created_by_id" UUID NOT NULL,
    "voided_at" TIMESTAMPTZ(6),
    "void_reason" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "bill_payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bill_payment_allocations" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "bill_payment_id" UUID NOT NULL,
    "bill_id" UUID NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,

    CONSTRAINT "bill_payment_allocations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ar_adjustments" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "number" VARCHAR(40) NOT NULL,
    "branch_id" UUID NOT NULL,
    "guardian_id" UUID NOT NULL,
    "invoice_id" UUID,
    "kind" "ArAdjustmentKind" NOT NULL,
    "adjustment_date" DATE NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "reason" TEXT NOT NULL,
    "cash_account_id" UUID,
    "status" "FinanceDocStatus" NOT NULL DEFAULT 'POSTED',
    "created_by_id" UUID NOT NULL,
    "voided_at" TIMESTAMPTZ(6),
    "void_reason" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ar_adjustments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cash_accounts" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "account_id" UUID NOT NULL,
    "branch_id" UUID,
    "kind" "CashAccountKind" NOT NULL,
    "bank_name" TEXT,
    "account_number" VARCHAR(40),
    "account_holder" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cash_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cash_transfers" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "number" VARCHAR(40) NOT NULL,
    "branch_id" UUID NOT NULL,
    "transfer_date" DATE NOT NULL,
    "from_account_id" UUID NOT NULL,
    "to_account_id" UUID NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "fee_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "reference" VARCHAR(100),
    "notes" TEXT,
    "status" "FinanceDocStatus" NOT NULL DEFAULT 'POSTED',
    "created_by_id" UUID NOT NULL,
    "voided_at" TIMESTAMPTZ(6),
    "void_reason" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cash_transfers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bank_statements" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "cash_account_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "period_start" DATE NOT NULL,
    "period_end" DATE NOT NULL,
    "opening_balance" DECIMAL(18,2) NOT NULL,
    "closing_balance" DECIMAL(18,2) NOT NULL,
    "status" "BankStatementStatus" NOT NULL DEFAULT 'OPEN',
    "imported_by_id" UUID NOT NULL,
    "reconciled_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "bank_statements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bank_statement_lines" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "statement_id" UUID NOT NULL,
    "line_no" INTEGER NOT NULL,
    "txn_date" DATE NOT NULL,
    "description" TEXT NOT NULL,
    "reference" VARCHAR(100),
    "amount" DECIMAL(18,2) NOT NULL,
    "journal_line_id" UUID,
    "matched_at" TIMESTAMPTZ(6),
    "matched_by_id" UUID,

    CONSTRAINT "bank_statement_lines_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "vendors_code_key" ON "vendors"("code");

-- CreateIndex
CREATE UNIQUE INDEX "bills_number_key" ON "bills"("number");

-- CreateIndex
CREATE INDEX "bills_branch_id_status_due_date_idx" ON "bills"("branch_id", "status", "due_date");

-- CreateIndex
CREATE INDEX "bills_vendor_id_bill_date_idx" ON "bills"("vendor_id", "bill_date");

-- CreateIndex
CREATE UNIQUE INDEX "bill_lines_bill_id_line_no_key" ON "bill_lines"("bill_id", "line_no");

-- CreateIndex
CREATE UNIQUE INDEX "bill_payments_number_key" ON "bill_payments"("number");

-- CreateIndex
CREATE INDEX "bill_payments_vendor_id_payment_date_idx" ON "bill_payments"("vendor_id", "payment_date");

-- CreateIndex
CREATE INDEX "bill_payments_branch_id_payment_date_idx" ON "bill_payments"("branch_id", "payment_date");

-- CreateIndex
CREATE INDEX "bill_payment_allocations_bill_id_idx" ON "bill_payment_allocations"("bill_id");

-- CreateIndex
CREATE UNIQUE INDEX "bill_payment_allocations_bill_payment_id_bill_id_key" ON "bill_payment_allocations"("bill_payment_id", "bill_id");

-- CreateIndex
CREATE UNIQUE INDEX "ar_adjustments_number_key" ON "ar_adjustments"("number");

-- CreateIndex
CREATE INDEX "ar_adjustments_guardian_id_adjustment_date_idx" ON "ar_adjustments"("guardian_id", "adjustment_date");

-- CreateIndex
CREATE INDEX "ar_adjustments_invoice_id_idx" ON "ar_adjustments"("invoice_id");

-- CreateIndex
CREATE INDEX "ar_adjustments_branch_id_adjustment_date_idx" ON "ar_adjustments"("branch_id", "adjustment_date");

-- CreateIndex
CREATE UNIQUE INDEX "cash_accounts_account_id_key" ON "cash_accounts"("account_id");

-- CreateIndex
CREATE UNIQUE INDEX "cash_transfers_number_key" ON "cash_transfers"("number");

-- CreateIndex
CREATE INDEX "cash_transfers_branch_id_transfer_date_idx" ON "cash_transfers"("branch_id", "transfer_date");

-- CreateIndex
CREATE INDEX "bank_statements_cash_account_id_period_end_idx" ON "bank_statements"("cash_account_id", "period_end");

-- CreateIndex
CREATE UNIQUE INDEX "bank_statement_lines_journal_line_id_key" ON "bank_statement_lines"("journal_line_id");

-- CreateIndex
CREATE UNIQUE INDEX "bank_statement_lines_statement_id_line_no_key" ON "bank_statement_lines"("statement_id", "line_no");

-- AddForeignKey
ALTER TABLE "journal_entries" ADD CONSTRAINT "journal_entries_bill_id_fkey" FOREIGN KEY ("bill_id") REFERENCES "bills"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_entries" ADD CONSTRAINT "journal_entries_bill_payment_id_fkey" FOREIGN KEY ("bill_payment_id") REFERENCES "bill_payments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_entries" ADD CONSTRAINT "journal_entries_ar_adjustment_id_fkey" FOREIGN KEY ("ar_adjustment_id") REFERENCES "ar_adjustments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_entries" ADD CONSTRAINT "journal_entries_cash_transfer_id_fkey" FOREIGN KEY ("cash_transfer_id") REFERENCES "cash_transfers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_entries" ADD CONSTRAINT "journal_entries_bank_line_id_fkey" FOREIGN KEY ("bank_line_id") REFERENCES "bank_statement_lines"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vendors" ADD CONSTRAINT "vendors_default_account_id_fkey" FOREIGN KEY ("default_account_id") REFERENCES "accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bills" ADD CONSTRAINT "bills_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bills" ADD CONSTRAINT "bills_vendor_id_fkey" FOREIGN KEY ("vendor_id") REFERENCES "vendors"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bills" ADD CONSTRAINT "bills_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bills" ADD CONSTRAINT "bills_approved_by_id_fkey" FOREIGN KEY ("approved_by_id") REFERENCES "profiles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bill_lines" ADD CONSTRAINT "bill_lines_bill_id_fkey" FOREIGN KEY ("bill_id") REFERENCES "bills"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bill_lines" ADD CONSTRAINT "bill_lines_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bill_payments" ADD CONSTRAINT "bill_payments_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bill_payments" ADD CONSTRAINT "bill_payments_vendor_id_fkey" FOREIGN KEY ("vendor_id") REFERENCES "vendors"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bill_payments" ADD CONSTRAINT "bill_payments_payment_account_id_fkey" FOREIGN KEY ("payment_account_id") REFERENCES "accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bill_payments" ADD CONSTRAINT "bill_payments_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bill_payment_allocations" ADD CONSTRAINT "bill_payment_allocations_bill_payment_id_fkey" FOREIGN KEY ("bill_payment_id") REFERENCES "bill_payments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bill_payment_allocations" ADD CONSTRAINT "bill_payment_allocations_bill_id_fkey" FOREIGN KEY ("bill_id") REFERENCES "bills"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ar_adjustments" ADD CONSTRAINT "ar_adjustments_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ar_adjustments" ADD CONSTRAINT "ar_adjustments_guardian_id_fkey" FOREIGN KEY ("guardian_id") REFERENCES "guardians"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ar_adjustments" ADD CONSTRAINT "ar_adjustments_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "invoices"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ar_adjustments" ADD CONSTRAINT "ar_adjustments_cash_account_id_fkey" FOREIGN KEY ("cash_account_id") REFERENCES "accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ar_adjustments" ADD CONSTRAINT "ar_adjustments_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_accounts" ADD CONSTRAINT "cash_accounts_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_accounts" ADD CONSTRAINT "cash_accounts_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_transfers" ADD CONSTRAINT "cash_transfers_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_transfers" ADD CONSTRAINT "cash_transfers_from_account_id_fkey" FOREIGN KEY ("from_account_id") REFERENCES "accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_transfers" ADD CONSTRAINT "cash_transfers_to_account_id_fkey" FOREIGN KEY ("to_account_id") REFERENCES "accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_transfers" ADD CONSTRAINT "cash_transfers_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bank_statements" ADD CONSTRAINT "bank_statements_cash_account_id_fkey" FOREIGN KEY ("cash_account_id") REFERENCES "cash_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bank_statements" ADD CONSTRAINT "bank_statements_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bank_statements" ADD CONSTRAINT "bank_statements_imported_by_id_fkey" FOREIGN KEY ("imported_by_id") REFERENCES "profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bank_statement_lines" ADD CONSTRAINT "bank_statement_lines_statement_id_fkey" FOREIGN KEY ("statement_id") REFERENCES "bank_statements"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bank_statement_lines" ADD CONSTRAINT "bank_statement_lines_journal_line_id_fkey" FOREIGN KEY ("journal_line_id") REFERENCES "journal_lines"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bank_statement_lines" ADD CONSTRAINT "bank_statement_lines_matched_by_id_fkey" FOREIGN KEY ("matched_by_id") REFERENCES "profiles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

