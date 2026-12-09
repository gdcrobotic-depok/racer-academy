-- =============================================================================
-- RACER Academy — Module 4 additions (general ledger)
-- Apply after 04_billing.sql:  npx prisma migrate dev --create-only --name accounting
-- =============================================================================

-- -----------------------------------------------------------------------------
-- The ledger is a projection of billing/expense documents. These partial unique
-- indexes make posting idempotent: concurrent sync runs (cron, after-commit hooks,
-- the "post now" button) can never post the same document twice.
-- -----------------------------------------------------------------------------
create unique index journal_one_entry_per_invoice
  on public.journal_entries (invoice_id)
  where source_type = 'INVOICE';

create unique index journal_one_entry_per_payment
  on public.journal_entries (payment_id, source_type)
  where payment_id is not null and source_type in ('PAYMENT', 'REFUND');

create unique index journal_one_entry_per_expense_step
  on public.journal_entries (expense_id, source_type)
  where expense_id is not null and source_type in ('EXPENSE', 'PAYMENT');

alter table public.payments
  add constraint payments_overpaid_chk check (overpaid_amount >= 0 and overpaid_amount <= amount);

-- Reports scan posted lines by date / branch / account.
create index if not exists journal_entries_posted_date
  on public.journal_entries (entry_date, branch_id)
  where status in ('POSTED', 'REVERSED');

-- Finance reads the expense category / bank accounts and branch list when filtering.
-- (accounts / fiscal_periods / journals policies already exist in 02_rls.sql)
