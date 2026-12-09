-- =============================================================================
-- Table privileges for the API role, made explicit.
--
-- 02_rls.sql assumed Supabase's default grants (every new public table granted to
-- anon/authenticated). Projects created with "Automatically expose new tables"
-- turned off don't get those, and every query under withRLS() then fails with
-- "permission denied". Privileges here only open the door; RLS policies still
-- decide which rows each role sees. anon stays at nothing.
-- New tables in later migrations must add their own grant.
-- =============================================================================

do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' and tablename <> '_prisma_migrations' loop
    if t = 'teacher_profiles' then
      -- Column-level select/update stay as granted in 02_rls.sql (PIN hash, lockout
      -- state and pay rate are hidden); a table-level grant would undo that.
      execute 'grant insert, delete on public.teacher_profiles to authenticated';
    else
      execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    end if;
  end loop;
end;
$$;

grant select on public.v_ledger_lines to authenticated;   -- security_invoker: caller's RLS applies
grant usage, select on all sequences in schema public to authenticated;

revoke all on public._prisma_migrations from anon, authenticated;
