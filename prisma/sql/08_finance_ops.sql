-- =============================================================================
-- RACER Academy — A/P, A/R adjustments, cash management (constraints, RLS, grants)
-- Runs after 07_finance_schema.sql (the Prisma-generated tables and enum values).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Integrity (whole rupiah, totals, document shape)
-- -----------------------------------------------------------------------------
alter table public.invoices
  add constraint invoices_credited_chk check (
    credited_amount >= 0 and credited_amount = round(credited_amount)
    and amount_paid + credited_amount <= total
  );

alter table public.vendors
  add constraint vendors_terms_chk check (payment_term_days between 0 and 365);

alter table public.bills
  add constraint bills_amounts_chk check (
    subtotal >= 0 and tax_total >= 0 and total = subtotal + tax_total
    and amount_paid >= 0 and amount_paid <= total
    and total = round(total) and amount_paid = round(amount_paid)
  ),
  add constraint bills_dates_chk check (due_date >= bill_date);

alter table public.bill_lines
  add constraint bill_lines_amount_chk check (amount > 0 and amount = round(amount));

alter table public.bill_payments
  add constraint bill_payments_amount_chk check (amount > 0 and amount = round(amount));

alter table public.bill_payment_allocations
  add constraint bill_payment_allocations_amount_chk check (amount > 0 and amount = round(amount));

alter table public.ar_adjustments
  add constraint ar_adjustments_amount_chk check (amount > 0 and amount = round(amount)),
  add constraint ar_adjustments_shape_chk check (
    (kind = 'CREDIT_REFUND' and invoice_id is null and cash_account_id is not null)
    or (kind <> 'CREDIT_REFUND' and invoice_id is not null and cash_account_id is null)
  );

alter table public.cash_transfers
  add constraint cash_transfers_amount_chk check (
    amount > 0 and fee_amount >= 0 and amount = round(amount) and fee_amount = round(fee_amount)
  ),
  add constraint cash_transfers_accounts_chk check (from_account_id <> to_account_id);

alter table public.bank_statements
  add constraint bank_statements_period_chk check (period_end >= period_start);

alter table public.bank_statement_lines
  add constraint bank_statement_lines_amount_chk check (amount <> 0);

-- -----------------------------------------------------------------------------
-- One posting per document (idempotency, same idea as 05_accounting.sql)
-- -----------------------------------------------------------------------------
create unique index journal_one_entry_per_bill
  on public.journal_entries (bill_id) where source_type = 'BILL';
create unique index journal_one_entry_per_bill_payment
  on public.journal_entries (bill_payment_id) where source_type = 'BILL_PAYMENT';
create unique index journal_one_entry_per_ar_adjustment
  on public.journal_entries (ar_adjustment_id)
  where source_type in ('CREDIT_NOTE', 'WRITE_OFF', 'CUSTOMER_CREDIT');
create unique index journal_one_entry_per_cash_transfer
  on public.journal_entries (cash_transfer_id) where source_type = 'CASH_TRANSFER';
create unique index journal_one_entry_per_bank_line
  on public.journal_entries (bank_line_id) where source_type = 'BANK_ADJUSTMENT';

create index journal_entries_bill_idx on public.journal_entries (bill_id) where bill_id is not null;
create index journal_entries_bill_payment_idx on public.journal_entries (bill_payment_id) where bill_payment_id is not null;
create index journal_entries_ar_adjustment_idx on public.journal_entries (ar_adjustment_id) where ar_adjustment_id is not null;
create index journal_entries_cash_transfer_idx on public.journal_entries (cash_transfer_id) where cash_transfer_id is not null;

-- -----------------------------------------------------------------------------
-- Chart of accounts: bank charges (transfers, reconciliation)
-- -----------------------------------------------------------------------------
insert into public.accounts (code, name, type, subtype, normal_balance, parent_id, system_key, is_postable)
select '6-2200', 'Biaya Administrasi Bank', 'EXPENSE', 'OPERATING_EXPENSE', 'DEBIT', p.id, 'EXP_BANK_CHARGES', true
  from public.accounts p
 where p.code = '6-0000'
   and not exists (select 1 from public.accounts where system_key = 'EXP_BANK_CHARGES');

-- Register the existing cash-equivalent accounts in the cash-account register.
insert into public.cash_accounts (account_id, kind)
select a.id,
       case a.system_key
         when 'CASH_ON_HAND' then 'PETTY_CASH'::public."CashAccountKind"
         when 'GATEWAY_CLEARING' then 'GATEWAY'::public."CashAccountKind"
         else 'BANK'::public."CashAccountKind"
       end
  from public.accounts a
 where a.cash_flow_category = 'CASH_EQUIVALENT' and a.is_postable
on conflict (account_id) do nothing;

-- -----------------------------------------------------------------------------
-- RLS — finance only, branch-scoped like journals (02_rls.sql)
-- -----------------------------------------------------------------------------
alter table public.vendors enable row level security;
alter table public.bills enable row level security;
alter table public.bill_lines enable row level security;
alter table public.bill_payments enable row level security;
alter table public.bill_payment_allocations enable row level security;
alter table public.ar_adjustments enable row level security;
alter table public.cash_accounts enable row level security;
alter table public.cash_transfers enable row level security;
alter table public.bank_statements enable row level security;
alter table public.bank_statement_lines enable row level security;

-- Shared master data (like the chart of accounts).
create policy vendors_finance on public.vendors for all to authenticated
  using ((select private.has_any_role('{FINANCE}')))
  with check ((select private.has_any_role('{FINANCE}')));
create policy cash_accounts_finance on public.cash_accounts for all to authenticated
  using ((select private.has_any_role('{FINANCE}')))
  with check ((select private.has_any_role('{FINANCE}'))
              and (branch_id is null or branch_id = any ((select private.finance_branches())::uuid[])));

-- Branch documents.
create policy bills_finance on public.bills for all to authenticated
  using (branch_id = any ((select private.finance_branches())::uuid[]))
  with check (branch_id = any ((select private.finance_branches())::uuid[]));
create policy bill_lines_finance on public.bill_lines for all to authenticated
  using (exists (select 1 from public.bills b where b.id = bill_lines.bill_id
                 and b.branch_id = any ((select private.finance_branches())::uuid[])))
  with check (exists (select 1 from public.bills b where b.id = bill_lines.bill_id
                      and b.branch_id = any ((select private.finance_branches())::uuid[])));
create policy bill_payments_finance on public.bill_payments for all to authenticated
  using (branch_id = any ((select private.finance_branches())::uuid[]))
  with check (branch_id = any ((select private.finance_branches())::uuid[]));
create policy bill_payment_allocations_finance on public.bill_payment_allocations for all to authenticated
  using (exists (select 1 from public.bill_payments p where p.id = bill_payment_allocations.bill_payment_id
                 and p.branch_id = any ((select private.finance_branches())::uuid[])))
  with check (exists (select 1 from public.bill_payments p where p.id = bill_payment_allocations.bill_payment_id
                      and p.branch_id = any ((select private.finance_branches())::uuid[])));
create policy ar_adjustments_finance on public.ar_adjustments for all to authenticated
  using (branch_id = any ((select private.finance_branches())::uuid[]))
  with check (branch_id = any ((select private.finance_branches())::uuid[]));
create policy cash_transfers_finance on public.cash_transfers for all to authenticated
  using (branch_id = any ((select private.finance_branches())::uuid[]))
  with check (branch_id = any ((select private.finance_branches())::uuid[]));
create policy bank_statements_finance on public.bank_statements for all to authenticated
  using (branch_id = any ((select private.finance_branches())::uuid[]))
  with check (branch_id = any ((select private.finance_branches())::uuid[]));
create policy bank_statement_lines_finance on public.bank_statement_lines for all to authenticated
  using (exists (select 1 from public.bank_statements s where s.id = bank_statement_lines.statement_id
                 and s.branch_id = any ((select private.finance_branches())::uuid[])))
  with check (exists (select 1 from public.bank_statements s where s.id = bank_statement_lines.statement_id
                      and s.branch_id = any ((select private.finance_branches())::uuid[])));

-- Table privileges (06_api_grants.sql): new tables need their own grant; anon gets nothing.
grant select, insert, update, delete on
  public.vendors, public.bills, public.bill_lines, public.bill_payments, public.bill_payment_allocations,
  public.ar_adjustments, public.cash_accounts, public.cash_transfers, public.bank_statements,
  public.bank_statement_lines
  to authenticated;
revoke all on
  public.vendors, public.bills, public.bill_lines, public.bill_payments, public.bill_payment_allocations,
  public.ar_adjustments, public.cash_accounts, public.cash_transfers, public.bank_statements,
  public.bank_statement_lines
  from anon;
