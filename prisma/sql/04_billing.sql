-- =============================================================================
-- RACER Academy — Module 3 additions (billing & payments)
-- Apply after 03_module2.sql:  npx prisma migrate dev --create-only --name billing
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Invoice / journal numbers from RLS-scoped sessions (managers, finance).
-- document_sequences has no API policies, so the generator becomes SECURITY DEFINER
-- with an explicit branch check. Service-connection calls (cron) have no auth.uid().
-- -----------------------------------------------------------------------------
create or replace function public.next_document_number(p_prefix text, p_branch_id uuid, p_date date)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_period text := to_char(p_date, 'YYYYMM');
  v_seq    int;
  v_code   text;
begin
  if (select auth.uid()) is not null and not (p_branch_id = any (private.billing_branches())) then
    raise exception 'Not allowed to number documents in this branch' using errcode = '42501';
  end if;

  insert into public.document_sequences (branch_id, prefix, period, last_value)
  values (p_branch_id, p_prefix, v_period, 1)
  on conflict (branch_id, prefix, period)
    do update set last_value = public.document_sequences.last_value + 1
  returning last_value into v_seq;

  select code into strict v_code from public.branches where id = p_branch_id;
  return format('%s/%s/%s/%s', p_prefix, v_code, v_period, lpad(v_seq::text, 4, '0'));
end;
$$;

revoke all on function public.next_document_number(text, uuid, date) from public, anon;
grant execute on function public.next_document_number(text, uuid, date) to authenticated;
grant execute on function public.next_invoice_number(uuid, date) to authenticated;
grant execute on function public.next_journal_number(uuid, date) to authenticated;

-- -----------------------------------------------------------------------------
-- Finance users bill against enrolments, so they need to read batch names.
-- (A hidden required relation would otherwise break Prisma reads.)
-- -----------------------------------------------------------------------------
create policy class_batches_billing_read on public.class_batches for select to authenticated
  using (branch_id = any ((select private.billing_branches())::uuid[]));

-- Finance issues invoices → enqueues invoice notifications / cancels reminders on payment.
create policy notification_jobs_billing_insert on public.notification_jobs for insert to authenticated
  with check (branch_id = any ((select private.billing_branches())::uuid[]) and status = 'QUEUED');
create policy notification_jobs_billing_cancel on public.notification_jobs for update to authenticated
  using (branch_id = any ((select private.billing_branches())::uuid[]) and status = 'QUEUED')
  with check (branch_id = any ((select private.billing_branches())::uuid[]) and status in ('QUEUED', 'CANCELLED'));

-- -----------------------------------------------------------------------------
-- Integrity
-- -----------------------------------------------------------------------------
-- IDR has no minor unit in practice; gateways reject fractional amounts.
alter table public.payments
  add constraint payments_whole_rupiah_chk check (amount = round(amount));
alter table public.invoices
  add constraint invoices_whole_rupiah_chk check (total = round(total) and amount_paid = round(amount_paid));

-- At most one live gateway charge per invoice and method (re-used instead of duplicated).
create unique index payments_one_pending_per_invoice_method
  on public.payments (invoice_id, method)
  where status = 'PENDING' and provider <> 'MANUAL';
