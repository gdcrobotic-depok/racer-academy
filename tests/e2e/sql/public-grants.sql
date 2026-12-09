-- `prisma db push --force-reset` recreates the public schema without Supabase's
-- default grants; restore them before applying prisma/sql/01–05 (which then
-- revokes what each role must not have). Same grants as a fresh Supabase project.
grant usage on schema public to anon, authenticated, service_role;
grant all on all tables in schema public to anon, authenticated, service_role;
grant all on all sequences in schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
