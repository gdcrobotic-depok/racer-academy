-- =============================================================================
-- RACER Academy — integrity layer (run after the Prisma `init` migration)
-- Things Prisma cannot model: CHECK / EXCLUDE constraints, partial uniques,
-- auth.users linkage, ledger invariants, atomic sequences.
-- =============================================================================

create extension if not exists btree_gist;

-- -----------------------------------------------------------------------------
-- Identity: profiles <-> auth.users
-- -----------------------------------------------------------------------------
alter table public.profiles
  add constraint profiles_id_fkey foreign key (id) references auth.users (id) on delete cascade;

create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email, full_name, phone, updated_at)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data ->> 'full_name', split_part(new.email, '@', 1), 'New user'),
    new.phone,
    now()
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_auth_user();

-- One role per (user, role, branch); NULL branch = global and must also be unique.
create unique index user_roles_unique on public.user_roles (user_id, role, branch_id) nulls not distinct;
alter table public.user_roles
  add constraint user_roles_scope_chk check (
    (role = 'SUPER_ADMIN' and branch_id is null)
    or (role = 'FINANCE')                                -- global or branch-scoped
    or (role in ('BRANCH_MANAGER', 'TEACHER') and branch_id is not null)
    or (role in ('PARENT', 'STUDENT'))
  );

-- -----------------------------------------------------------------------------
-- Value checks
-- -----------------------------------------------------------------------------
alter table public.leads
  add constraint leads_child_age_chk check (child_age between 3 and 18),
  add constraint leads_phone_chk check (parent_phone ~ '^\+[1-9][0-9]{7,14}$');

alter table public.guardians
  add constraint guardians_phone_chk check (phone ~ '^\+[1-9][0-9]{7,14}$');

alter table public.teacher_availability
  add constraint teacher_availability_time_chk check (
    day_of_week between 0 and 6 and start_minute >= 0 and end_minute <= 1440 and end_minute > start_minute
  );

alter table public.class_schedules
  add constraint class_schedules_time_chk check (
    day_of_week between 0 and 6 and start_minute >= 0 and end_minute <= 1440 and end_minute > start_minute
  );

alter table public.courses
  add constraint courses_age_chk check (min_age <= max_age);

alter table public.rooms
  add constraint rooms_capacity_chk check (capacity > 0);

alter table public.class_batches
  add constraint class_batches_capacity_chk check (capacity > 0),
  add constraint class_batches_dates_chk check (end_date is null or end_date >= start_date);

alter table public.trial_slots
  add constraint trial_slots_time_chk check (ends_at > starts_at),
  add constraint trial_slots_capacity_chk check (capacity > 0 and booked_count between 0 and capacity);

alter table public.class_sessions
  add constraint class_sessions_time_chk check (ends_at > starts_at);

alter table public.subscriptions
  add constraint subscriptions_billing_day_chk check (billing_day between 1 and 28),
  add constraint subscriptions_discount_chk check (discount_percent between 0 and 100);

alter table public.billing_plans
  add constraint billing_plans_price_chk check (price >= 0 and registration_fee >= 0),
  add constraint billing_plans_term_chk check (cycle <> 'TERM' or term_months > 0);

alter table public.invoices
  add constraint invoices_amounts_chk check (
    subtotal >= 0 and discount_total >= 0 and tax_total >= 0 and total >= 0
    and amount_paid >= 0 and amount_paid <= total
    and total = subtotal - discount_total + tax_total
  ),
  add constraint invoices_dates_chk check (due_date >= issue_date),
  add constraint invoices_period_chk check (period_end is null or period_end >= period_start);

alter table public.invoice_items
  add constraint invoice_items_amount_chk check (
    quantity > 0 and unit_price >= 0 and discount >= 0 and amount >= 0
    and amount = round(quantity * unit_price - discount, 2)
  );

alter table public.payments
  add constraint payments_amount_chk check (amount > 0 and fee_amount >= 0 and fee_amount <= amount);

alter table public.expenses
  add constraint expenses_amount_chk check (amount > 0 and tax_amount >= 0);

alter table public.kit_maintenance_logs
  add constraint kit_maintenance_cost_chk check (cost >= 0);

alter table public.project_submissions
  add constraint project_submissions_score_chk check (score is null or score >= 0);

alter table public.fiscal_periods
  add constraint fiscal_periods_month_chk check (month between 1 and 12 and end_date >= start_date);

-- -----------------------------------------------------------------------------
-- Scheduling: no double-booked rooms or teachers
-- (trial slots vs class sessions are cross-checked in trial-scheduling.service)
-- -----------------------------------------------------------------------------
alter table public.class_sessions
  add constraint class_sessions_room_no_overlap exclude using gist (
    room_id with =, tstzrange(starts_at, ends_at, '[)') with &&
  ) where (status <> 'CANCELLED'),
  add constraint class_sessions_teacher_no_overlap exclude using gist (
    teacher_id with =, tstzrange(starts_at, ends_at, '[)') with &&
  ) where (status <> 'CANCELLED');

alter table public.trial_slots
  add constraint trial_slots_room_no_overlap exclude using gist (
    room_id with =, tstzrange(starts_at, ends_at, '[)') with &&
  ) where (cancelled_at is null),
  add constraint trial_slots_teacher_no_overlap exclude using gist (
    teacher_id with =, tstzrange(starts_at, ends_at, '[)') with &&
  ) where (cancelled_at is null);

-- -----------------------------------------------------------------------------
-- Kits: at most one open assignment / one active trial reservation per kit
-- -----------------------------------------------------------------------------
create unique index kit_assignments_one_open_per_kit
  on public.kit_assignments (kit_id) where returned_at is null;

alter table public.kit_assignments
  add constraint kit_assignments_target_chk check (
    student_id is not null or batch_id is not null or session_id is not null
  ),
  add constraint kit_assignments_return_chk check (returned_at is null or returned_at >= assigned_at);

-- -----------------------------------------------------------------------------
-- Leads: one live trial booking per lead
-- -----------------------------------------------------------------------------
create unique index trial_bookings_one_active_per_lead
  on public.trial_bookings (lead_id) where status in ('BOOKED', 'CONFIRMED');

-- -----------------------------------------------------------------------------
-- Document numbering: atomic, gap-free per branch + prefix + month.
-- Call inside the same transaction that inserts the document so a rollback
-- also rolls back the counter.
--   select public.next_invoice_number('<branch uuid>', date '2026-10-24');
--   -> 'INV/BDG/202610/0001'
-- -----------------------------------------------------------------------------
create or replace function public.next_document_number(p_prefix text, p_branch_id uuid, p_date date)
returns text
language plpgsql
set search_path = ''
as $$
declare
  v_period text := to_char(p_date, 'YYYYMM');
  v_seq    int;
  v_code   text;
begin
  insert into public.document_sequences (branch_id, prefix, period, last_value)
  values (p_branch_id, p_prefix, v_period, 1)
  on conflict (branch_id, prefix, period)
    do update set last_value = public.document_sequences.last_value + 1
  returning last_value into v_seq;

  select code into strict v_code from public.branches where id = p_branch_id;
  return format('%s/%s/%s/%s', p_prefix, v_code, v_period, lpad(v_seq::text, 4, '0'));
end;
$$;

create or replace function public.next_invoice_number(p_branch_id uuid, p_date date)
returns text language sql set search_path = '' as $$
  select public.next_document_number('INV', p_branch_id, p_date)
$$;

create or replace function public.next_journal_number(p_branch_id uuid, p_date date)
returns text language sql set search_path = '' as $$
  select public.next_document_number('JE', p_branch_id, p_date)
$$;

-- -----------------------------------------------------------------------------
-- Ledger invariants
-- -----------------------------------------------------------------------------
alter table public.journal_lines
  add constraint journal_lines_amount_chk check (
    debit >= 0 and credit >= 0 and ((debit > 0 and credit = 0) or (credit > 0 and debit = 0))
  );

-- Lines inherit branch from their entry; only postable, active accounts.
create or replace function public.journal_line_before_write()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_postable boolean;
  v_active   boolean;
begin
  select branch_id into strict new.branch_id
  from public.journal_entries where id = new.journal_entry_id;

  select is_postable, is_active into strict v_postable, v_active
  from public.accounts where id = new.account_id;

  if not v_postable or not v_active then
    raise exception 'Account % is not postable', new.account_id using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create trigger journal_lines_before_write
  before insert or update on public.journal_lines
  for each row execute function public.journal_line_before_write();

-- Posted / reversed entries and their lines are immutable.
create or replace function public.journal_guard_immutable()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_status public."JournalStatus";
begin
  if tg_table_name = 'journal_entries' then
    if old.status = 'DRAFT' then
      return coalesce(new, old);
    end if;
    -- Only allowed change on a posted entry: POSTED -> REVERSED (status column alone).
    if tg_op = 'UPDATE' and old.status = 'POSTED' and new.status = 'REVERSED'
       and (to_jsonb(new) - 'status') = (to_jsonb(old) - 'status') then
      return new;
    end if;
    raise exception 'Journal entry % is % and cannot be modified', old.number, old.status
      using errcode = 'P0001';
  else
    select status into v_status from public.journal_entries
    where id = case when tg_op = 'INSERT' then new.journal_entry_id else old.journal_entry_id end;
    if v_status is not null and v_status <> 'DRAFT' then
      raise exception 'Lines of a % journal entry cannot be modified', v_status using errcode = 'P0001';
    end if;
    return coalesce(new, old);
  end if;
end;
$$;

create trigger journal_entries_immutable
  before update or delete on public.journal_entries
  for each row execute function public.journal_guard_immutable();

create trigger journal_lines_immutable
  before insert or update or delete on public.journal_lines
  for each row execute function public.journal_guard_immutable();

-- Posting rules: balanced, >= 2 lines, period open, entry date inside period.
create or replace function public.journal_validate_posting()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_debit   numeric(18, 2);
  v_credit  numeric(18, 2);
  v_lines   int;
  v_period  public.fiscal_periods%rowtype;
begin
  if new.status <> 'POSTED' then
    return null;
  end if;

  select coalesce(sum(debit), 0), coalesce(sum(credit), 0), count(*)
    into v_debit, v_credit, v_lines
  from public.journal_lines where journal_entry_id = new.id;

  if v_lines < 2 or v_debit <> v_credit or v_debit = 0 then
    raise exception 'Journal % is unbalanced (debit %, credit %, lines %)', new.number, v_debit, v_credit, v_lines
      using errcode = 'P0001';
  end if;

  select * into strict v_period from public.fiscal_periods where id = new.fiscal_period_id;
  if v_period.status = 'LOCKED' then
    raise exception 'Fiscal period %-% is locked', v_period.year, v_period.month using errcode = 'P0001';
  end if;
  if new.entry_date not between v_period.start_date and v_period.end_date then
    raise exception 'Entry date % outside fiscal period %-%', new.entry_date, v_period.year, v_period.month
      using errcode = 'P0001';
  end if;
  return null;
end;
$$;

-- Deferred: lines may be inserted after the header within the same transaction.
create constraint trigger journal_entries_validate_posting
  after insert or update of status on public.journal_entries
  deferrable initially deferred
  for each row execute function public.journal_validate_posting();

-- -----------------------------------------------------------------------------
-- Reporting helper: posted balances by account / branch / month
-- (services filter by date range; this view keeps report SQL short)
-- -----------------------------------------------------------------------------
create or replace view public.v_ledger_lines
with (security_invoker = true)            -- respects RLS of the caller
as
select
  jl.id              as line_id,
  je.id              as entry_id,
  je.number          as entry_number,
  je.entry_date,
  je.branch_id,
  je.source_type,
  a.id               as account_id,
  a.code             as account_code,
  a.name             as account_name,
  a.type             as account_type,
  a.subtype          as account_subtype,
  a.normal_balance,
  a.cash_flow_category,
  jl.debit,
  jl.credit,
  case when a.normal_balance = 'DEBIT' then jl.debit - jl.credit else jl.credit - jl.debit end as signed_amount,
  jl.memo
from public.journal_lines jl
join public.journal_entries je on je.id = jl.journal_entry_id and je.status in ('POSTED', 'REVERSED')
join public.accounts a on a.id = jl.account_id;

-- -----------------------------------------------------------------------------
-- Generic updated_at safety net for writes that bypass Prisma (SQL, supabase-js)
-- -----------------------------------------------------------------------------
create or replace function public.touch_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

do $$
declare t text;
begin
  for t in
    select c.table_name from information_schema.columns c
    where c.table_schema = 'public' and c.column_name = 'updated_at'
      and c.table_name in (select table_name from information_schema.tables
                           where table_schema = 'public' and table_type = 'BASE TABLE')
  loop
    execute format('create trigger %I before update on public.%I for each row execute function public.touch_updated_at()',
                   t || '_touch_updated_at', t);
  end loop;
end;
$$;
