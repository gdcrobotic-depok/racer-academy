-- =============================================================================
-- 10 — Schools (B2B extracurricular): integrity, posting idempotency, accounts, RLS, grants.
-- Runs after 09 in its own transaction (09 adds JournalSource values used here).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Integrity
-- -----------------------------------------------------------------------------
alter table public.schools
  add constraint schools_population_chk check (student_population is null or student_population >= 0);

alter table public.school_deals
  add constraint school_deals_value_chk check (expected_value >= 0 and expected_value = round(expected_value)),
  add constraint school_deals_students_chk check (expected_students is null or expected_students >= 0);

alter table public.school_demos
  add constraint school_demos_duration_chk check (duration_minutes between 15 and 480),
  add constraint school_demos_participants_chk check (
    (expected_participants is null or expected_participants >= 0)
    and (actual_participants is null or actual_participants >= 0)
  );

alter table public.school_contracts
  add constraint school_contracts_dates_chk check (end_date >= start_date),
  add constraint school_contracts_terms_chk check (
    installments between 1 and 12
    and payment_term_days between 0 and 120
    and tax_percent between 0 and 100
    and min_billed_students >= 0
    and max_students between 1 and 500
    and price_per_student >= 0 and price_per_student = round(price_per_student)
    and flat_fee >= 0 and flat_fee = round(flat_fee)
  ),
  add constraint school_contracts_pricing_chk check (
    (pricing_model = 'PER_STUDENT_MONTHLY' and price_per_student > 0)
    or (pricing_model = 'FLAT_PER_TERM' and flat_fee > 0)
  );

alter table public.school_invoices
  add constraint school_invoices_amounts_chk check (
    subtotal >= 0 and tax_amount >= 0 and total = subtotal + tax_amount
    and amount_paid >= 0 and amount_paid <= total
    and total = round(total) and tax_amount = round(tax_amount) and amount_paid = round(amount_paid)
  ),
  add constraint school_invoices_dates_chk check (due_date >= issue_date);

alter table public.school_invoice_lines
  add constraint school_invoice_lines_amount_chk check (
    quantity > 0 and unit_price >= 0 and amount >= 0 and amount = round(amount)
  );

alter table public.school_payments
  add constraint school_payments_amount_chk check (
    amount >= 0 and withholding_amount >= 0 and amount + withholding_amount > 0
    and amount = round(amount) and withholding_amount = round(withholding_amount)
  );

create index students_school_idx on public.students (school_id) where school_id is not null;

-- -----------------------------------------------------------------------------
-- One posting per document
-- -----------------------------------------------------------------------------
create unique index journal_one_entry_per_school_invoice
  on public.journal_entries (school_invoice_id) where source_type = 'SCHOOL_INVOICE';
create unique index journal_one_entry_per_school_payment
  on public.journal_entries (school_payment_id) where source_type = 'SCHOOL_PAYMENT';
create index journal_entries_school_invoice_idx on public.journal_entries (school_invoice_id) where school_invoice_id is not null;
create index journal_entries_school_payment_idx on public.journal_entries (school_payment_id) where school_payment_id is not null;

-- -----------------------------------------------------------------------------
-- Chart of accounts: school receivables and extracurricular revenue
-- -----------------------------------------------------------------------------
insert into public.accounts (code, name, type, subtype, normal_balance, cash_flow_category, parent_id, system_key, is_postable)
select '1-1410', 'Piutang Sekolah (Ekstrakurikuler)', 'ASSET', 'CURRENT_ASSET', 'DEBIT', 'OPERATING', p.id, 'AR_SCHOOLS', true
  from public.accounts p
 where p.code = '1-1000'
   and not exists (select 1 from public.accounts where system_key = 'AR_SCHOOLS');

insert into public.accounts (code, name, type, subtype, normal_balance, parent_id, system_key, is_postable)
select '4-1800', 'Pendapatan Ekstrakurikuler Sekolah', 'REVENUE', 'OPERATING_REVENUE', 'CREDIT', p.id, 'REV_EXTRACURRICULAR', true
  from public.accounts p
 where p.code = '4-0000'
   and not exists (select 1 from public.accounts where system_key = 'REV_EXTRACURRICULAR');

-- -----------------------------------------------------------------------------
-- RLS: back office reads (managers + finance), branch managers run the programme,
-- billing (managers + finance) owns invoices and payments.
-- -----------------------------------------------------------------------------
alter table public.schools enable row level security;
alter table public.school_contacts enable row level security;
alter table public.school_deals enable row level security;
alter table public.school_activities enable row level security;
alter table public.school_demos enable row level security;
alter table public.school_contracts enable row level security;
alter table public.school_invoices enable row level security;
alter table public.school_invoice_lines enable row level security;
alter table public.school_payments enable row level security;

create policy schools_office_read on public.schools for select to authenticated
  using (branch_id = any ((select private.office_branches())::uuid[]));
create policy schools_manager_write on public.schools for all to authenticated
  using (branch_id = any ((select private.manager_branches())::uuid[]))
  with check (branch_id = any ((select private.manager_branches())::uuid[]));

-- Child tables follow their school.
create policy school_contacts_office_read on public.school_contacts for select to authenticated
  using (exists (select 1 from public.schools s where s.id = school_contacts.school_id
                 and s.branch_id = any ((select private.office_branches())::uuid[])));
create policy school_contacts_manager_write on public.school_contacts for all to authenticated
  using (exists (select 1 from public.schools s where s.id = school_contacts.school_id
                 and s.branch_id = any ((select private.manager_branches())::uuid[])))
  with check (exists (select 1 from public.schools s where s.id = school_contacts.school_id
                      and s.branch_id = any ((select private.manager_branches())::uuid[])));

create policy school_deals_office_read on public.school_deals for select to authenticated
  using (exists (select 1 from public.schools s where s.id = school_deals.school_id
                 and s.branch_id = any ((select private.office_branches())::uuid[])));
create policy school_deals_manager_write on public.school_deals for all to authenticated
  using (exists (select 1 from public.schools s where s.id = school_deals.school_id
                 and s.branch_id = any ((select private.manager_branches())::uuid[])))
  with check (exists (select 1 from public.schools s where s.id = school_deals.school_id
                      and s.branch_id = any ((select private.manager_branches())::uuid[])));

create policy school_activities_office_read on public.school_activities for select to authenticated
  using (exists (select 1 from public.schools s where s.id = school_activities.school_id
                 and s.branch_id = any ((select private.office_branches())::uuid[])));
create policy school_activities_manager_write on public.school_activities for all to authenticated
  using (exists (select 1 from public.schools s where s.id = school_activities.school_id
                 and s.branch_id = any ((select private.manager_branches())::uuid[])))
  with check (exists (select 1 from public.schools s where s.id = school_activities.school_id
                      and s.branch_id = any ((select private.manager_branches())::uuid[])));

create policy school_demos_office_read on public.school_demos for select to authenticated
  using (branch_id = any ((select private.office_branches())::uuid[]));
create policy school_demos_teacher_read on public.school_demos for select to authenticated
  using (teacher_id = (select private.my_teacher_id()));
create policy school_demos_manager_write on public.school_demos for all to authenticated
  using (branch_id = any ((select private.manager_branches())::uuid[]))
  with check (branch_id = any ((select private.manager_branches())::uuid[]));

create policy school_contracts_office_read on public.school_contracts for select to authenticated
  using (branch_id = any ((select private.office_branches())::uuid[]));
create policy school_contracts_manager_write on public.school_contracts for all to authenticated
  using (branch_id = any ((select private.manager_branches())::uuid[]))
  with check (branch_id = any ((select private.manager_branches())::uuid[]));

create policy school_invoices_billing on public.school_invoices for all to authenticated
  using (branch_id = any ((select private.billing_branches())::uuid[]))
  with check (branch_id = any ((select private.billing_branches())::uuid[]));
create policy school_invoice_lines_billing on public.school_invoice_lines for all to authenticated
  using (exists (select 1 from public.school_invoices i where i.id = school_invoice_lines.invoice_id
                 and i.branch_id = any ((select private.billing_branches())::uuid[])))
  with check (exists (select 1 from public.school_invoices i where i.id = school_invoice_lines.invoice_id
                      and i.branch_id = any ((select private.billing_branches())::uuid[])));
create policy school_payments_billing on public.school_payments for all to authenticated
  using (branch_id = any ((select private.billing_branches())::uuid[]))
  with check (branch_id = any ((select private.billing_branches())::uuid[]));

grant select, insert, update, delete on
  public.schools, public.school_contacts, public.school_deals, public.school_activities, public.school_demos,
  public.school_contracts, public.school_invoices, public.school_invoice_lines, public.school_payments
  to authenticated;
revoke all on
  public.schools, public.school_contacts, public.school_deals, public.school_activities, public.school_demos,
  public.school_contracts, public.school_invoices, public.school_invoice_lines, public.school_payments
  from anon;
