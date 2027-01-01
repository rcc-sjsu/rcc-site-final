-- Run as the migration owner. Set the scoped login's password separately
-- after applying this migration.
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'rcc_officer_runtime') then
    create role rcc_officer_runtime nologin;
  end if;
end
$$;
alter role rcc_officer_runtime noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
alter role rcc_officer_runtime set search_path to pg_catalog, public, pg_temp;
grant usage on schema public to rcc_officer_runtime;

-- Invalidate outstanding plaintext reset identifiers and remove rate-limit
-- keys that recorded old reset callback paths.
delete from public.rcc_auth_verification where identifier like 'reset-password:%';
delete from public.rcc_auth_rate_limit where key like '%|/reset-password/%';
alter table public.rcc_auth_verification drop constraint if exists rcc_auth_verification_no_plain_reset;
alter table public.rcc_auth_verification add constraint rcc_auth_verification_no_plain_reset
  check (identifier not like 'reset-password:%');

create table if not exists public.rcc_auth_email_cooldown (
  recipient text primary key,
  available_at timestamptz not null
);
alter table public.rcc_auth_email_cooldown enable row level security;
revoke all on public.rcc_auth_email_cooldown from public, anon, authenticated, service_role;

grant select, insert, update on public.rcc_auth_user to rcc_officer_runtime;
grant select, insert, update, delete on
  public.rcc_auth_account, public.rcc_auth_session, public.rcc_auth_verification, public.rcc_auth_rate_limit
  to rcc_officer_runtime;
grant select, insert, update on public.rcc_auth_email_cooldown to rcc_officer_runtime;
revoke insert (email, role), update (email, role) on public.rcc_editors from rcc_officer_runtime;
grant select on public.rcc_editors to rcc_officer_runtime;
grant insert (email), delete on public.rcc_editors to rcc_officer_runtime;
-- PostgreSQL requires an UPDATE column grant for SELECT FOR SHARE. The
-- UPDATE policy allows locking existing rows but rejects changing them.
grant update (email) on public.rcc_editors to rcc_officer_runtime;
grant select on public.rcc_listings to rcc_officer_runtime;
grant insert (kind, title, description, start_date, end_date, time_label, location, link, published),
  update (kind, title, description, start_date, end_date, time_label, location, link, published)
  on public.rcc_listings to rcc_officer_runtime;

drop policy if exists rcc_officer_user_runtime on public.rcc_auth_user;
create policy rcc_officer_user_runtime on public.rcc_auth_user
  for all to rcc_officer_runtime using (true) with check (true);
drop policy if exists rcc_officer_account_runtime on public.rcc_auth_account;
create policy rcc_officer_account_runtime on public.rcc_auth_account
  for all to rcc_officer_runtime using (true) with check (true);
drop policy if exists rcc_officer_session_runtime on public.rcc_auth_session;
create policy rcc_officer_session_runtime on public.rcc_auth_session
  for all to rcc_officer_runtime using (true) with check (true);
drop policy if exists rcc_officer_verification_runtime on public.rcc_auth_verification;
create policy rcc_officer_verification_runtime on public.rcc_auth_verification
  for all to rcc_officer_runtime using (true) with check (true);
drop policy if exists rcc_officer_rate_limit_runtime on public.rcc_auth_rate_limit;
create policy rcc_officer_rate_limit_runtime on public.rcc_auth_rate_limit
  for all to rcc_officer_runtime using (true) with check (true);
drop policy if exists rcc_officer_cooldown_runtime on public.rcc_auth_email_cooldown;
create policy rcc_officer_cooldown_runtime on public.rcc_auth_email_cooldown
  for all to rcc_officer_runtime using (true) with check (true);
drop policy if exists rcc_officer_editor_read on public.rcc_editors;
create policy rcc_officer_editor_read on public.rcc_editors
  for select to rcc_officer_runtime using (true);
drop policy if exists rcc_officer_editor_insert on public.rcc_editors;
create policy rcc_officer_editor_insert on public.rcc_editors
  for insert to rcc_officer_runtime with check (role = 'editor');
drop policy if exists rcc_officer_editor_delete on public.rcc_editors;
create policy rcc_officer_editor_delete on public.rcc_editors
  for delete to rcc_officer_runtime using (role = 'editor');
drop policy if exists rcc_officer_editor_update on public.rcc_editors;
drop policy if exists rcc_officer_editor_lock on public.rcc_editors;
create policy rcc_officer_editor_lock on public.rcc_editors
  for update to rcc_officer_runtime using (true) with check (false);
drop policy if exists rcc_officer_listing_runtime on public.rcc_listings;
create policy rcc_officer_listing_runtime on public.rcc_listings
  for all to rcc_officer_runtime using (true) with check (true);
