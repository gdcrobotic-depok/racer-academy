-- =============================================================================
-- 18 — Public class registration (/daftar). Additive only.
-- A parent picks an open class + price plan; guardian, student (INACTIVE until paid),
-- enrolment, subscription and the first invoice are created at once. Payment goes
-- through the gateway (Midtrans) or a bank-transfer proof that staff verify.
-- =============================================================================

-- CreateEnum
CREATE TYPE "RegistrationStatus" AS ENUM ('PENDING_PAYMENT', 'WAITING_VERIFICATION', 'PAID', 'CANCELLED');

-- CreateEnum
CREATE TYPE "TransferProofStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- CreateTable
CREATE TABLE "registrations" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "public_token" TEXT NOT NULL DEFAULT replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
    "branch_id" UUID NOT NULL,
    "parent_name" TEXT NOT NULL,
    "parent_phone" VARCHAR(20) NOT NULL,
    "parent_email" TEXT,
    "child_name" TEXT NOT NULL,
    "child_age" SMALLINT NOT NULL,
    "batch_id" UUID NOT NULL,
    "plan_id" UUID NOT NULL,
    "guardian_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "enrollment_id" UUID NOT NULL,
    "invoice_id" UUID NOT NULL,
    "status" "RegistrationStatus" NOT NULL DEFAULT 'PENDING_PAYMENT',
    "consent_at" TIMESTAMPTZ(6) NOT NULL,
    "utm_source" TEXT,
    "utm_medium" TEXT,
    "utm_campaign" TEXT,
    "paid_at" TIMESTAMPTZ(6),
    "cancelled_at" TIMESTAMPTZ(6),
    "cancel_reason" TEXT,
    "cancelled_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "registrations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "registration_transfer_proofs" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "registration_id" UUID NOT NULL,
    "payer_name" TEXT NOT NULL,
    "bank_name" TEXT NOT NULL,
    "transferred_on" DATE NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "file_name" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "status" "TransferProofStatus" NOT NULL DEFAULT 'PENDING',
    "reject_reason" TEXT,
    "reviewed_by_id" UUID,
    "reviewed_at" TIMESTAMPTZ(6),
    "payment_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "registration_transfer_proofs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "registration_settings" (
    "id" SMALLINT NOT NULL DEFAULT 1,
    "bank_name" TEXT,
    "account_number" TEXT,
    "account_name" TEXT,
    "updated_by_id" UUID,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "registration_settings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "registrations_public_token_key" ON "registrations"("public_token");

-- CreateIndex
CREATE UNIQUE INDEX "registrations_student_id_key" ON "registrations"("student_id");

-- CreateIndex
CREATE UNIQUE INDEX "registrations_enrollment_id_key" ON "registrations"("enrollment_id");

-- CreateIndex
CREATE UNIQUE INDEX "registrations_invoice_id_key" ON "registrations"("invoice_id");

-- CreateIndex
CREATE INDEX "registrations_branch_id_status_created_at_idx" ON "registrations"("branch_id", "status", "created_at" DESC);

-- CreateIndex
CREATE INDEX "registrations_parent_phone_idx" ON "registrations"("parent_phone");

-- CreateIndex
CREATE UNIQUE INDEX "registration_transfer_proofs_payment_id_key" ON "registration_transfer_proofs"("payment_id");

-- CreateIndex
CREATE INDEX "registration_transfer_proofs_registration_id_created_at_idx" ON "registration_transfer_proofs"("registration_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "registration_transfer_proofs_status_idx" ON "registration_transfer_proofs"("status");

-- AddForeignKey
ALTER TABLE "registrations" ADD CONSTRAINT "registrations_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "registrations" ADD CONSTRAINT "registrations_batch_id_fkey" FOREIGN KEY ("batch_id") REFERENCES "class_batches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "registrations" ADD CONSTRAINT "registrations_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "billing_plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "registrations" ADD CONSTRAINT "registrations_guardian_id_fkey" FOREIGN KEY ("guardian_id") REFERENCES "guardians"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "registrations" ADD CONSTRAINT "registrations_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "registrations" ADD CONSTRAINT "registrations_enrollment_id_fkey" FOREIGN KEY ("enrollment_id") REFERENCES "enrollments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "registrations" ADD CONSTRAINT "registrations_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "registrations" ADD CONSTRAINT "registrations_cancelled_by_id_fkey" FOREIGN KEY ("cancelled_by_id") REFERENCES "profiles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "registration_transfer_proofs" ADD CONSTRAINT "registration_transfer_proofs_registration_id_fkey" FOREIGN KEY ("registration_id") REFERENCES "registrations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "registration_transfer_proofs" ADD CONSTRAINT "registration_transfer_proofs_reviewed_by_id_fkey" FOREIGN KEY ("reviewed_by_id") REFERENCES "profiles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "registration_transfer_proofs" ADD CONSTRAINT "registration_transfer_proofs_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "payments"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- -----------------------------------------------------------------------------
-- Integrity
-- -----------------------------------------------------------------------------
alter table public.registrations
  add constraint registrations_child_age_chk check (child_age between 3 and 18),
  add constraint registrations_cancel_chk check ((status = 'CANCELLED') = (cancelled_at is not null)),
  add constraint registrations_paid_chk check (status <> 'PAID' or paid_at is not null);

alter table public.registration_transfer_proofs
  add constraint registration_proofs_amount_chk check (amount > 0),
  add constraint registration_proofs_review_chk check ((status = 'PENDING') = (reviewed_at is null)),
  add constraint registration_proofs_reject_chk check (status <> 'REJECTED' or reject_reason is not null);

-- At most one proof waiting per registration.
create unique index registration_proofs_one_pending_idx
  on public.registration_transfer_proofs (registration_id) where status = 'PENDING';

alter table public.registration_settings
  add constraint registration_settings_single_row_chk check (id = 1);
insert into public.registration_settings (id, updated_at) values (1, now()) on conflict do nothing;

-- -----------------------------------------------------------------------------
-- Paid hook. Called inside the payment transaction (lib/services/registration/
-- registration-hooks.ts). Security definer because the caller may be a finance user
-- under RLS; it only acts when the invoice really is PAID.
-- -----------------------------------------------------------------------------
create or replace function private.mark_registration_paid(p_invoice_id uuid, p_paid_at timestamptz)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  v_reg record;
begin
  if not exists (select 1 from public.invoices where id = p_invoice_id and status = 'PAID') then
    return false;
  end if;

  select id, student_id, status into v_reg
    from public.registrations where invoice_id = p_invoice_id for update;
  if not found or v_reg.status in ('PAID', 'CANCELLED') then
    return false;
  end if;

  update public.registrations
     set status = 'PAID', paid_at = p_paid_at, updated_at = now()
   where id = v_reg.id;
  update public.students
     set status = 'ACTIVE', updated_at = now()
   where id = v_reg.student_id and status = 'INACTIVE';
  update public.registration_transfer_proofs
     set status = 'REJECTED', reviewed_at = now(),
         reject_reason = 'Tagihan sudah lunas lewat pembayaran lain — cek apakah dana transfer perlu dikembalikan.'
   where registration_id = v_reg.id and status = 'PENDING';
  return true;
end
$$;
revoke all on function private.mark_registration_paid(uuid, timestamptz) from public;
grant execute on function private.mark_registration_paid(uuid, timestamptz) to authenticated;

-- -----------------------------------------------------------------------------
-- RLS: branch managers and finance read their branches' registrations; writes go
-- through server actions on the service connection after a permission check.
-- -----------------------------------------------------------------------------
alter table public.registrations enable row level security;
alter table public.registration_transfer_proofs enable row level security;
alter table public.registration_settings enable row level security;

create policy registrations_office_read on public.registrations for select to authenticated
  using (branch_id = any ((select private.office_branches())::uuid[]));
create policy registration_proofs_office_read on public.registration_transfer_proofs for select to authenticated
  using (exists (
    select 1 from public.registrations r
     where r.id = registration_transfer_proofs.registration_id
       and r.branch_id = any ((select private.office_branches())::uuid[])
  ));
create policy registration_settings_staff_read on public.registration_settings for select to authenticated
  using ((select private.has_any_role('{BRANCH_MANAGER,FINANCE}')));

grant select on public.registrations, public.registration_transfer_proofs, public.registration_settings to authenticated;
revoke all on public.registrations, public.registration_transfer_proofs, public.registration_settings from anon;
