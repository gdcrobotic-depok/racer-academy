-- =============================================================================
-- RACER Academy — Row Level Security
-- Applies to supabase-js (user JWT) and Prisma via withRLS() (SET LOCAL ROLE authenticated).
-- The service connection (cron, webhooks, posting rules) bypasses RLS by design.
--
-- Pattern: helper functions return uuid[] and are wrapped in (select …) so Postgres
-- evaluates them once per statement (initPlan), not once per row.
-- =============================================================================

create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

-- -----------------------------------------------------------------------------
-- Helper functions (SECURITY DEFINER: read user_roles etc. without recursing into RLS)
-- -----------------------------------------------------------------------------

-- Branches where the caller holds any of p_roles. SUPER_ADMIN always qualifies;
-- a role row with branch_id NULL covers every branch.
create or replace function private.branch_ids(p_roles public."Role"[])
returns uuid[]
language sql stable security definer set search_path = ''
as $$
  select coalesce(array_agg(b.id), '{}')
  from public.branches b
  where exists (
    select 1 from public.user_roles ur
    where ur.user_id = (select auth.uid())
      and (ur.role = 'SUPER_ADMIN' or ur.role = any (p_roles))
      and (ur.branch_id is null or ur.branch_id = b.id)
  )
$$;

create or replace function private.is_super_admin()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.user_roles
                 where user_id = (select auth.uid()) and role = 'SUPER_ADMIN')
$$;

create or replace function private.has_any_role(p_roles public."Role"[])
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.user_roles
                 where user_id = (select auth.uid()) and (role = 'SUPER_ADMIN' or role = any (p_roles)))
$$;

create or replace function private.manager_branches() returns uuid[]
  language sql stable set search_path = '' as $$ select private.branch_ids('{BRANCH_MANAGER}') $$;
create or replace function private.staff_branches() returns uuid[]
  language sql stable set search_path = '' as $$ select private.branch_ids('{BRANCH_MANAGER,TEACHER}') $$;
create or replace function private.billing_branches() returns uuid[]
  language sql stable set search_path = '' as $$ select private.branch_ids('{BRANCH_MANAGER,FINANCE}') $$;
create or replace function private.finance_branches() returns uuid[]
  language sql stable set search_path = '' as $$ select private.branch_ids('{FINANCE}') $$;
-- Back-office people who may see student/guardian records branch-wide.
create or replace function private.office_branches() returns uuid[]
  language sql stable set search_path = '' as $$ select private.branch_ids('{BRANCH_MANAGER,FINANCE}') $$;

create or replace function private.my_teacher_id()
returns uuid
language sql stable security definer set search_path = ''
as $$
  select id from public.teacher_profiles where user_id = (select auth.uid()) and is_active
$$;

-- Batches the caller teaches (primary teacher or any session teacher, e.g. substitute).
create or replace function private.my_teaching_batch_ids()
returns uuid[]
language sql stable security definer set search_path = ''
as $$
  select coalesce(array_agg(distinct x.batch_id), '{}') from (
    select b.id as batch_id from public.class_batches b
    where b.primary_teacher_id = (select private.my_teacher_id())
    union
    select s.batch_id from public.class_sessions s
    where s.teacher_id = (select private.my_teacher_id())
  ) x
$$;

create or replace function private.my_teaching_student_ids()
returns uuid[]
language sql stable security definer set search_path = ''
as $$
  select coalesce(array_agg(distinct e.student_id), '{}')
  from public.enrollments e
  where e.batch_id = any ((select private.my_teaching_batch_ids())::uuid[])
$$;

create or replace function private.my_guardian_id()
returns uuid
language sql stable security definer set search_path = ''
as $$
  select id from public.guardians where user_id = (select auth.uid())
$$;

-- Students the caller may see as family: their children (guardian) or themselves (student login).
create or replace function private.my_family_student_ids()
returns uuid[]
language sql stable security definer set search_path = ''
as $$
  select coalesce(array_agg(distinct sid), '{}') from (
    select sg.student_id as sid from public.student_guardians sg
    where sg.guardian_id = (select private.my_guardian_id())
    union
    select s.id from public.students s where s.user_id = (select auth.uid())
  ) x
$$;

create or replace function private.my_family_batch_ids()
returns uuid[]
language sql stable security definer set search_path = ''
as $$
  select coalesce(array_agg(distinct batch_id), '{}') from public.enrollments
  where student_id = any ((select private.my_family_student_ids())::uuid[])
$$;

revoke all on all functions in schema private from public, anon;
grant execute on all functions in schema private to authenticated;

-- -----------------------------------------------------------------------------
-- Baseline: RLS on everywhere, anon gets nothing (public pages go through server actions)
-- -----------------------------------------------------------------------------
do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    -- No FORCE: the table owner (Prisma service connection) must keep bypassing RLS
    -- for cron jobs, webhooks and system posting rules.
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
  end loop;
end;
$$;
revoke all on public.v_ledger_lines from anon;

-- Column-level privileges: PIN hash, lockout state and pay rate never reach API roles.
-- (A column REVOKE is ineffective while a table-level grant exists, so re-grant explicitly.)
revoke select, update on public.teacher_profiles from authenticated;
grant select (id, user_id, employee_code, max_students_per_slot, specialties, is_active, created_at, updated_at)
  on public.teacher_profiles to authenticated;
grant update (max_students_per_slot, specialties, is_active, updated_at)
  on public.teacher_profiles to authenticated;

-- =============================================================================
-- IDENTITY
-- =============================================================================

create policy branches_read on public.branches for select to authenticated
  using (is_active or (select private.is_super_admin()));
create policy branches_admin on public.branches for all to authenticated
  using ((select private.is_super_admin())) with check ((select private.is_super_admin()));

create policy profiles_self_read on public.profiles for select to authenticated
  using (
    id = (select auth.uid())
    or (select private.is_super_admin())
    or exists (select 1 from public.user_roles ur
               where ur.user_id = profiles.id
                 and ur.branch_id = any ((select private.office_branches())::uuid[]))
  );
create policy profiles_self_update on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));
create policy profiles_admin on public.profiles for all to authenticated
  using ((select private.is_super_admin())) with check ((select private.is_super_admin()));

create policy user_roles_read on public.user_roles for select to authenticated
  using (
    user_id = (select auth.uid())
    or (select private.is_super_admin())
    or branch_id = any ((select private.manager_branches())::uuid[])
  );
-- Only SUPER_ADMIN grants roles (branch managers request via app → audited server action).
create policy user_roles_admin on public.user_roles for all to authenticated
  using ((select private.is_super_admin())) with check ((select private.is_super_admin()));

create policy teacher_profiles_read on public.teacher_profiles for select to authenticated
  using (user_id = (select auth.uid()) or (select private.has_any_role('{BRANCH_MANAGER}')));
create policy teacher_profiles_admin on public.teacher_profiles for all to authenticated
  using ((select private.is_super_admin())) with check ((select private.is_super_admin()));

create policy teacher_availability_read on public.teacher_availability for select to authenticated
  using (branch_id = any ((select private.staff_branches())::uuid[]));
create policy teacher_availability_write on public.teacher_availability for all to authenticated
  using (branch_id = any ((select private.manager_branches())::uuid[])
         or teacher_id = (select private.my_teacher_id()))
  with check (branch_id = any ((select private.manager_branches())::uuid[])
              or (teacher_id = (select private.my_teacher_id())
                  and branch_id = any ((select private.staff_branches())::uuid[])));

-- =============================================================================
-- PEOPLE
-- =============================================================================

create policy guardians_read on public.guardians for select to authenticated
  using (
    branch_id = any ((select private.office_branches())::uuid[])
    or id = (select private.my_guardian_id())
    or exists (select 1 from public.student_guardians sg
               where sg.guardian_id = guardians.id
                 and sg.student_id = any ((select private.my_teaching_student_ids())::uuid[]))
  );
create policy guardians_write on public.guardians for all to authenticated
  using (branch_id = any ((select private.manager_branches())::uuid[]))
  with check (branch_id = any ((select private.manager_branches())::uuid[]));
create policy guardians_self_update on public.guardians for update to authenticated
  using (id = (select private.my_guardian_id())) with check (id = (select private.my_guardian_id()));

create policy students_read on public.students for select to authenticated
  using (
    branch_id = any ((select private.office_branches())::uuid[])
    or id = any ((select private.my_teaching_student_ids())::uuid[])
    or id = any ((select private.my_family_student_ids())::uuid[])
  );
create policy students_write on public.students for all to authenticated
  using (branch_id = any ((select private.manager_branches())::uuid[]))
  with check (branch_id = any ((select private.manager_branches())::uuid[]));

create policy student_guardians_read on public.student_guardians for select to authenticated
  using (
    guardian_id = (select private.my_guardian_id())
    or student_id = any ((select private.my_teaching_student_ids())::uuid[])
    or exists (select 1 from public.students s where s.id = student_guardians.student_id
               and s.branch_id = any ((select private.office_branches())::uuid[]))
  );
create policy student_guardians_write on public.student_guardians for all to authenticated
  using (exists (select 1 from public.students s where s.id = student_guardians.student_id
                 and s.branch_id = any ((select private.manager_branches())::uuid[])))
  with check (exists (select 1 from public.students s where s.id = student_guardians.student_id
                      and s.branch_id = any ((select private.manager_branches())::uuid[])));

-- =============================================================================
-- MODULE 1 — CRM & TRIALS (managers; teachers see the trials they run)
-- =============================================================================

create policy leads_manager on public.leads for all to authenticated
  using (branch_id = any ((select private.manager_branches())::uuid[]))
  with check (branch_id = any ((select private.manager_branches())::uuid[]));

create policy lead_activities_manager on public.lead_activities for all to authenticated
  using (exists (select 1 from public.leads l where l.id = lead_activities.lead_id
                 and l.branch_id = any ((select private.manager_branches())::uuid[])))
  with check (exists (select 1 from public.leads l where l.id = lead_activities.lead_id
                      and l.branch_id = any ((select private.manager_branches())::uuid[])));

create policy trial_slots_read on public.trial_slots for select to authenticated
  using (branch_id = any ((select private.staff_branches())::uuid[]));
create policy trial_slots_write on public.trial_slots for all to authenticated
  using (branch_id = any ((select private.manager_branches())::uuid[]))
  with check (branch_id = any ((select private.manager_branches())::uuid[]));

create policy trial_bookings_manager on public.trial_bookings for all to authenticated
  using (exists (select 1 from public.trial_slots ts where ts.id = trial_bookings.slot_id
                 and ts.branch_id = any ((select private.manager_branches())::uuid[])))
  with check (exists (select 1 from public.trial_slots ts where ts.id = trial_bookings.slot_id
                      and ts.branch_id = any ((select private.manager_branches())::uuid[])));
create policy trial_bookings_teacher_read on public.trial_bookings for select to authenticated
  using (exists (select 1 from public.trial_slots ts where ts.id = trial_bookings.slot_id
                 and ts.teacher_id = (select private.my_teacher_id())));
-- Teacher records attendance + feedback for their own trial (column scope enforced in the server action).
create policy trial_bookings_teacher_update on public.trial_bookings for update to authenticated
  using (exists (select 1 from public.trial_slots ts where ts.id = trial_bookings.slot_id
                 and ts.teacher_id = (select private.my_teacher_id())))
  with check (exists (select 1 from public.trial_slots ts where ts.id = trial_bookings.slot_id
                      and ts.teacher_id = (select private.my_teacher_id())));

-- Teachers need lead names for their trial roster.
create policy leads_teacher_read on public.leads for select to authenticated
  using (exists (select 1 from public.trial_bookings tb
                 join public.trial_slots ts on ts.id = tb.slot_id
                 where tb.lead_id = leads.id and ts.teacher_id = (select private.my_teacher_id())));

-- =============================================================================
-- CATALOGUE (readable by every signed-in user, managed by SUPER_ADMIN)
-- =============================================================================
do $$
declare t text;
begin
  foreach t in array array['courses', 'course_modules', 'lessons', 'projects', 'badges', 'milestones', 'kit_types']
  loop
    execute format('create policy %I on public.%I for select to authenticated using (true)', t || '_read', t);
    execute format('create policy %I on public.%I for all to authenticated
                      using ((select private.is_super_admin())) with check ((select private.is_super_admin()))',
                   t || '_admin', t);
  end loop;
end;
$$;

-- =============================================================================
-- MODULE 2 — OPERATIONS
-- =============================================================================

-- Branch-scoped resources: staff read, managers write.
do $$
declare t text;
begin
  foreach t in array array['rooms', 'kits', 'class_batches', 'class_sessions'] loop
    execute format('create policy %I on public.%I for select to authenticated
                      using (branch_id = any ((select private.staff_branches())::uuid[]))', t || '_staff_read', t);
    execute format('create policy %I on public.%I for all to authenticated
                      using (branch_id = any ((select private.manager_branches())::uuid[]))
                      with check (branch_id = any ((select private.manager_branches())::uuid[]))', t || '_manager_write', t);
  end loop;
end;
$$;

-- Teachers run their own sessions (status, notes, QR nonce).
create policy class_sessions_teacher_update on public.class_sessions for update to authenticated
  using (teacher_id = (select private.my_teacher_id()))
  with check (teacher_id = (select private.my_teacher_id()));

-- Families see the schedule of batches their children are in.
create policy class_batches_family_read on public.class_batches for select to authenticated
  using (id = any ((select private.my_family_batch_ids())::uuid[]));
create policy class_sessions_family_read on public.class_sessions for select to authenticated
  using (batch_id = any ((select private.my_family_batch_ids())::uuid[]));

create policy class_schedules_read on public.class_schedules for select to authenticated
  using (exists (select 1 from public.class_batches b where b.id = class_schedules.batch_id
                 and (b.branch_id = any ((select private.staff_branches())::uuid[])
                      or b.id = any ((select private.my_family_batch_ids())::uuid[]))));
create policy class_schedules_write on public.class_schedules for all to authenticated
  using (exists (select 1 from public.class_batches b where b.id = class_schedules.batch_id
                 and b.branch_id = any ((select private.manager_branches())::uuid[])))
  with check (exists (select 1 from public.class_batches b where b.id = class_schedules.batch_id
                      and b.branch_id = any ((select private.manager_branches())::uuid[])));

create policy enrollments_read on public.enrollments for select to authenticated
  using (
    batch_id = any ((select private.my_teaching_batch_ids())::uuid[])
    or student_id = any ((select private.my_family_student_ids())::uuid[])
    or exists (select 1 from public.class_batches b where b.id = enrollments.batch_id
               and b.branch_id = any ((select private.office_branches())::uuid[]))
  );
create policy enrollments_write on public.enrollments for all to authenticated
  using (exists (select 1 from public.class_batches b where b.id = enrollments.batch_id
                 and b.branch_id = any ((select private.manager_branches())::uuid[])))
  with check (exists (select 1 from public.class_batches b where b.id = enrollments.batch_id
                      and b.branch_id = any ((select private.manager_branches())::uuid[])));

create policy attendance_read on public.attendance for select to authenticated
  using (
    student_id = any ((select private.my_family_student_ids())::uuid[])
    or exists (select 1 from public.class_sessions s where s.id = attendance.session_id
               and (s.branch_id = any ((select private.manager_branches())::uuid[])
                    or s.batch_id = any ((select private.my_teaching_batch_ids())::uuid[])))
  );
create policy attendance_write on public.attendance for all to authenticated
  using (exists (select 1 from public.class_sessions s where s.id = attendance.session_id
                 and (s.branch_id = any ((select private.manager_branches())::uuid[])
                      or s.teacher_id = (select private.my_teacher_id()))))
  with check (exists (select 1 from public.class_sessions s where s.id = attendance.session_id
                      and (s.branch_id = any ((select private.manager_branches())::uuid[])
                           or s.teacher_id = (select private.my_teacher_id()))));
-- QR self check-in is performed by /api/attendance/check-in after verifying the signed token,
-- so students never get a direct INSERT policy here.

create policy kit_assignments_staff on public.kit_assignments for all to authenticated
  using (exists (select 1 from public.kits k where k.id = kit_assignments.kit_id
                 and k.branch_id = any ((select private.staff_branches())::uuid[])))
  with check (exists (select 1 from public.kits k where k.id = kit_assignments.kit_id
                      and k.branch_id = any ((select private.staff_branches())::uuid[])));
create policy kit_assignments_family_read on public.kit_assignments for select to authenticated
  using (student_id = any ((select private.my_family_student_ids())::uuid[]));

create policy kit_maintenance_staff_read on public.kit_maintenance_logs for select to authenticated
  using (exists (select 1 from public.kits k where k.id = kit_maintenance_logs.kit_id
                 and k.branch_id = any ((select private.staff_branches())::uuid[])));
create policy kit_maintenance_staff_insert on public.kit_maintenance_logs for insert to authenticated
  with check (reported_by_id = (select auth.uid())
              and exists (select 1 from public.kits k where k.id = kit_maintenance_logs.kit_id
                          and k.branch_id = any ((select private.staff_branches())::uuid[])));
create policy kit_maintenance_manager_write on public.kit_maintenance_logs for update to authenticated
  using (exists (select 1 from public.kits k where k.id = kit_maintenance_logs.kit_id
                 and k.branch_id = any ((select private.manager_branches())::uuid[])))
  with check (exists (select 1 from public.kits k where k.id = kit_maintenance_logs.kit_id
                      and k.branch_id = any ((select private.manager_branches())::uuid[])));

-- =============================================================================
-- MODULE 2 — LMS PROGRESS (teacher writes for own students; family reads)
-- =============================================================================
do $$
declare t text;
begin
  foreach t in array array['lesson_progress', 'project_submissions', 'student_badges', 'student_milestones'] loop
    execute format($f$
      create policy %I on public.%I for select to authenticated using (
        student_id = any ((select private.my_family_student_ids())::uuid[])
        or student_id = any ((select private.my_teaching_student_ids())::uuid[])
        or exists (select 1 from public.students s where s.id = %I.student_id
                   and s.branch_id = any ((select private.manager_branches())::uuid[]))
      )$f$, t || '_read', t, t);
    execute format($f$
      create policy %I on public.%I for all to authenticated using (
        student_id = any ((select private.my_teaching_student_ids())::uuid[])
        or exists (select 1 from public.students s where s.id = %I.student_id
                   and s.branch_id = any ((select private.manager_branches())::uuid[]))
      ) with check (
        student_id = any ((select private.my_teaching_student_ids())::uuid[])
        or exists (select 1 from public.students s where s.id = %I.student_id
                   and s.branch_id = any ((select private.manager_branches())::uuid[]))
      )$f$, t || '_staff_write', t, t, t);
  end loop;
end;
$$;

-- Students / parents can submit project work (never score it).
create policy project_submissions_family_insert on public.project_submissions for insert to authenticated
  with check (
    student_id = any ((select private.my_family_student_ids())::uuid[])
    and status = 'SUBMITTED' and score is null and reviewed_by_id is null
  );

-- =============================================================================
-- MODULE 3 — BILLING (managers + finance; families read their own)
-- =============================================================================

create policy billing_plans_read on public.billing_plans for select to authenticated
  using (branch_id is null or branch_id = any ((select private.staff_branches())::uuid[])
         or branch_id = any ((select private.billing_branches())::uuid[]));
create policy billing_plans_write on public.billing_plans for all to authenticated
  using ((select private.is_super_admin()) or branch_id = any ((select private.billing_branches())::uuid[]))
  with check ((select private.is_super_admin()) or branch_id = any ((select private.billing_branches())::uuid[]));

do $$
declare t text;
begin
  foreach t in array array['subscriptions', 'invoices', 'payments'] loop
    execute format('create policy %I on public.%I for all to authenticated
                      using (branch_id = any ((select private.billing_branches())::uuid[]))
                      with check (branch_id = any ((select private.billing_branches())::uuid[]))', t || '_office', t);
  end loop;
end;
$$;

create policy subscriptions_family_read on public.subscriptions for select to authenticated
  using (guardian_id = (select private.my_guardian_id()));
create policy invoices_family_read on public.invoices for select to authenticated
  using (guardian_id = (select private.my_guardian_id()) and status <> 'DRAFT');
create policy payments_family_read on public.payments for select to authenticated
  using (exists (select 1 from public.invoices i where i.id = payments.invoice_id
                 and i.guardian_id = (select private.my_guardian_id())));

create policy invoice_items_read on public.invoice_items for select to authenticated
  using (exists (select 1 from public.invoices i where i.id = invoice_items.invoice_id
                 and (i.branch_id = any ((select private.billing_branches())::uuid[])
                      or (i.guardian_id = (select private.my_guardian_id()) and i.status <> 'DRAFT'))));
create policy invoice_items_write on public.invoice_items for all to authenticated
  using (exists (select 1 from public.invoices i where i.id = invoice_items.invoice_id
                 and i.status = 'DRAFT' and i.branch_id = any ((select private.billing_branches())::uuid[])))
  with check (exists (select 1 from public.invoices i where i.id = invoice_items.invoice_id
                      and i.status = 'DRAFT' and i.branch_id = any ((select private.billing_branches())::uuid[])));

-- payment_webhook_events, document_sequences: RLS on, no policies → service role only.

-- =============================================================================
-- MODULE 4 — ACCOUNTING (SUPER_ADMIN + FINANCE only)
-- =============================================================================

create policy accounts_finance_read on public.accounts for select to authenticated
  using ((select private.has_any_role('{FINANCE}')));
create policy accounts_finance_write on public.accounts for all to authenticated
  using ((select private.has_any_role('{FINANCE}')))
  with check ((select private.has_any_role('{FINANCE}')));

create policy fiscal_periods_finance on public.fiscal_periods for all to authenticated
  using ((select private.has_any_role('{FINANCE}')))
  with check ((select private.has_any_role('{FINANCE}')));

create policy journal_entries_finance on public.journal_entries for all to authenticated
  using (branch_id = any ((select private.finance_branches())::uuid[]))
  with check (branch_id = any ((select private.finance_branches())::uuid[]));

create policy journal_lines_finance on public.journal_lines for all to authenticated
  using (branch_id = any ((select private.finance_branches())::uuid[]))
  with check (exists (select 1 from public.journal_entries je where je.id = journal_lines.journal_entry_id
                      and je.branch_id = any ((select private.finance_branches())::uuid[])));

-- Expenses: managers draft & view their branch; finance approves / pays.
create policy expenses_read on public.expenses for select to authenticated
  using (branch_id = any ((select private.billing_branches())::uuid[]));
create policy expenses_manager_draft on public.expenses for insert to authenticated
  with check (branch_id = any ((select private.manager_branches())::uuid[])
              and status = 'DRAFT' and created_by_id = (select auth.uid()));
create policy expenses_manager_edit_draft on public.expenses for update to authenticated
  using (branch_id = any ((select private.manager_branches())::uuid[]) and status = 'DRAFT')
  with check (branch_id = any ((select private.manager_branches())::uuid[]) and status = 'DRAFT');
create policy expenses_finance on public.expenses for all to authenticated
  using (branch_id = any ((select private.finance_branches())::uuid[]))
  with check (branch_id = any ((select private.finance_branches())::uuid[]));

-- =============================================================================
-- NOTIFICATIONS & AUDIT
-- =============================================================================

create policy notification_templates_read on public.notification_templates for select to authenticated
  using ((select private.has_any_role('{BRANCH_MANAGER}')));
create policy notification_templates_admin on public.notification_templates for all to authenticated
  using ((select private.is_super_admin())) with check ((select private.is_super_admin()));

create policy notification_jobs_read on public.notification_jobs for select to authenticated
  using (branch_id = any ((select private.manager_branches())::uuid[]) or (select private.is_super_admin()));
-- Staff actions enqueue (outbox, same transaction) and cancel still-queued messages.
-- Sending / status updates are done by the dispatcher on the service connection.
create policy notification_jobs_manager_insert on public.notification_jobs for insert to authenticated
  with check (branch_id = any ((select private.manager_branches())::uuid[]) and status = 'QUEUED');
create policy notification_jobs_manager_cancel on public.notification_jobs for update to authenticated
  using (branch_id = any ((select private.manager_branches())::uuid[]) and status = 'QUEUED')
  with check (branch_id = any ((select private.manager_branches())::uuid[]) and status in ('QUEUED', 'CANCELLED'));

create policy audit_logs_admin_read on public.audit_logs for select to authenticated
  using ((select private.is_super_admin()));
-- Inserts come from the server (service connection) only.
