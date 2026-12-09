-- =============================================================================
-- RACER Academy — Module 2 additions (students, classes, attendance, LMS)
-- Apply after 02_rls.sql:  npx prisma migrate dev --create-only --name module2
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Student codes: RCR-{BRANCH}-0001, gap-free per branch.
-- SECURITY DEFINER because document_sequences has no API policies; the caller must
-- manage the branch (service-connection calls have no auth.uid() and are trusted).
-- -----------------------------------------------------------------------------
create or replace function public.next_student_code(p_branch_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_seq  int;
  v_code text;
begin
  if (select auth.uid()) is not null and not (p_branch_id = any (private.manager_branches())) then
    raise exception 'Not allowed to create students in this branch' using errcode = '42501';
  end if;

  insert into public.document_sequences (branch_id, prefix, period, last_value)
  values (p_branch_id, 'STU', '000000', 1)
  on conflict (branch_id, prefix, period)
    do update set last_value = public.document_sequences.last_value + 1
  returning last_value into v_seq;

  select code into strict v_code from public.branches where id = p_branch_id;
  return format('RCR-%s-%s', v_code, lpad(v_seq::text, 4, '0'));
end;
$$;

revoke all on function public.next_student_code(uuid) from public, anon;
grant execute on function public.next_student_code(uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- A batch becomes ONGOING when its first session is completed. Done in the DB so
-- teachers (who cannot update class_batches) trigger it by completing a session.
-- -----------------------------------------------------------------------------
create or replace function public.class_session_completed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.class_batches
     set status = 'ONGOING', updated_at = now()
   where id = new.batch_id and status in ('PLANNED', 'OPEN');
  return null;
end;
$$;

create trigger class_sessions_mark_batch_ongoing
  after update of status on public.class_sessions
  for each row
  when (new.status = 'COMPLETED' and old.status <> 'COMPLETED')
  execute function public.class_session_completed();

-- -----------------------------------------------------------------------------
-- Teachers enqueue notifications (absence notices, badge awards) from their sessions.
-- -----------------------------------------------------------------------------
create policy notification_jobs_staff_insert on public.notification_jobs for insert to authenticated
  with check (branch_id = any ((select private.staff_branches())::uuid[]) and status = 'QUEUED');

-- -----------------------------------------------------------------------------
-- Integrity
-- -----------------------------------------------------------------------------
-- One open kit per student per batch.
create unique index kit_assignments_one_open_per_student_batch
  on public.kit_assignments (student_id, batch_id)
  where returned_at is null and student_id is not null and batch_id is not null;

-- Badge criteria must be an object with a type when present.
alter table public.badges
  add constraint badges_criteria_chk check (criteria is null or (jsonb_typeof(criteria) = 'object' and criteria ? 'type'));

alter table public.lesson_progress
  add constraint lesson_progress_completed_chk check (status <> 'COMPLETED' or completed_at is not null);
