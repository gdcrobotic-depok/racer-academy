-- =============================================================================
-- 14 — WhatsApp AI agent: integrity, singleton settings row, RLS, grants.
-- Runs after 13 in its own transaction (13 adds WhatsAppSource 'AGENT').
-- =============================================================================

alter table public.whatsapp_messages drop constraint whatsapp_messages_source_chk;
alter table public.whatsapp_messages
  add constraint whatsapp_messages_source_chk check (
    (direction = 'INBOUND' and source = 'PROVIDER')
    or (direction = 'OUTBOUND' and source in ('NOTIFICATION', 'STAFF', 'AGENT'))
  );

create index whatsapp_messages_agent_run_idx on public.whatsapp_messages (agent_run_id) where agent_run_id is not null;
-- At most one open draft per chat.
create unique index wa_agent_runs_one_pending_per_chat on public.wa_agent_runs (contact_phone) where status = 'PENDING_APPROVAL';

alter table public.wa_agent_settings add constraint wa_agent_settings_singleton_chk check (id = 1);
insert into public.wa_agent_settings (id, enabled, autopilot, updated_at) values (1, false, false, now())
  on conflict (id) do nothing;

alter table public.wa_knowledge
  add constraint wa_knowledge_size_chk check (char_length(title) between 1 and 200 and char_length(content) between 1 and 8000);

-- -----------------------------------------------------------------------------
-- RLS. Drafts are read by the same people as the Inbox; approving / rejecting runs
-- through server actions that check permissions and then use the service connection.
-- FAQ and settings: readable by branch managers, editable by super admins.
-- -----------------------------------------------------------------------------
alter table public.wa_agent_runs enable row level security;
alter table public.wa_knowledge enable row level security;
alter table public.wa_agent_settings enable row level security;

create policy wa_agent_runs_manager_read on public.wa_agent_runs for select to authenticated
  using (
    branch_id = any ((select private.manager_branches())::uuid[])
    or (branch_id is null and (select private.has_any_role('{BRANCH_MANAGER}')))
  );

create policy wa_knowledge_manager_read on public.wa_knowledge for select to authenticated
  using (
    branch_id is null and (select private.has_any_role('{BRANCH_MANAGER}'))
    or branch_id = any ((select private.manager_branches())::uuid[])
  );
create policy wa_knowledge_admin on public.wa_knowledge for all to authenticated
  using ((select private.is_super_admin())) with check ((select private.is_super_admin()));

create policy wa_agent_settings_manager_read on public.wa_agent_settings for select to authenticated
  using ((select private.has_any_role('{BRANCH_MANAGER}')));
create policy wa_agent_settings_admin on public.wa_agent_settings for update to authenticated
  using ((select private.is_super_admin())) with check ((select private.is_super_admin()));

grant select on public.wa_agent_runs to authenticated;
grant select, insert, update, delete on public.wa_knowledge to authenticated;
grant select, update (enabled, autopilot, extra_instructions, updated_at) on public.wa_agent_settings to authenticated;
revoke all on public.wa_agent_runs, public.wa_knowledge, public.wa_agent_settings from anon;
