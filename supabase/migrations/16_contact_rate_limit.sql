-- Contact form quotas get their own table. They used to share
-- rcc_auth_rate_limit, which Better Auth prunes on its own (shorter) window,
-- so ordinary sign-in traffic could erase a contact counter early.
create table if not exists public.rcc_contact_rate_limit (
  key text primary key,
  count integer not null check (count >= 0),
  window_started_at bigint not null
);

alter table public.rcc_contact_rate_limit enable row level security;
revoke all on public.rcc_contact_rate_limit from public, anon, authenticated, service_role;
grant select, insert, update on public.rcc_contact_rate_limit to rcc_officer_runtime;

drop policy if exists rcc_contact_rate_limit_runtime on public.rcc_contact_rate_limit;
create policy rcc_contact_rate_limit_runtime on public.rcc_contact_rate_limit
  for all to rcc_officer_runtime using (true) with check (true);

-- Old contact counters in the Better Auth table are no longer read.
delete from public.rcc_auth_rate_limit where key like 'rcc-contact:%';
