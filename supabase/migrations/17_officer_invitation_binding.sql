-- Bind sign-in state to the current invitation.
--
-- Revoking access (and inviting an address that has no access) deletes the
-- address's auth user row. Its sessions and sign-in methods go with it
-- (on delete cascade), so a re-invited address starts from a brand-new user
-- id, and in-flight writes for the old one fail on the foreign key.
--
-- The runtime role may only delete users whose address has no invitation, so
-- a bug or injection in the app can't sign out (or erase) a current officer
-- this way.
--
-- Accepted low risks (to revisit):
-- * Reset timing: the reset-password request takes measurably different time
--   for invited and uninvited addresses.
-- * In-flight sign-in across a revoke and re-invite: a sign-in already in
--   progress (a setup link being redeemed, a Google callback) when an address
--   is removed and then invited again within the same moment can finish under
--   the new invitation. It needs the same link or mailbox, and both steps by
--   an admin while the request is in flight.

grant delete on public.rcc_auth_user to rcc_officer_runtime;

drop policy if exists rcc_officer_user_runtime on public.rcc_auth_user;
drop policy if exists rcc_officer_user_runtime_select on public.rcc_auth_user;
drop policy if exists rcc_officer_user_runtime_insert on public.rcc_auth_user;
drop policy if exists rcc_officer_user_runtime_update on public.rcc_auth_user;
drop policy if exists rcc_officer_user_runtime_delete on public.rcc_auth_user;
create policy rcc_officer_user_runtime_select on public.rcc_auth_user
  for select to rcc_officer_runtime using (true);
create policy rcc_officer_user_runtime_insert on public.rcc_auth_user
  for insert to rcc_officer_runtime with check (true);
create policy rcc_officer_user_runtime_update on public.rcc_auth_user
  for update to rcc_officer_runtime using (true) with check (true);
create policy rcc_officer_user_runtime_delete on public.rcc_auth_user
  for delete to rcc_officer_runtime
  using (not exists (select 1 from public.rcc_editors e where e.email = rcc_auth_user.email));

-- Once a password exists (set or reset), any unused setup link for that
-- address stops working: a setup link is only for first-time enrollment.
create or replace function public.rcc_officer_retire_setup_links()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  target text;
begin
  if new."providerId" <> 'credential' or new.password is null then
    return null;
  end if;
  select lower(u.email) into target from public.rcc_auth_user u where u.id = new."userId";
  if target is null then
    return null;
  end if;
  delete from public.rcc_auth_verification v
    where v.identifier like 'magic-link:%'
      and strpos(lower(v.value), '"email":"' || target || '"') > 0;
  return null;
end
$$;

revoke all on function public.rcc_officer_retire_setup_links()
  from public, anon, authenticated, service_role;
grant execute on function public.rcc_officer_retire_setup_links() to rcc_officer_runtime;

drop trigger if exists rcc_officer_retire_setup_links on public.rcc_auth_account;
create trigger rcc_officer_retire_setup_links after insert or update of password on public.rcc_auth_account
  for each row execute function public.rcc_officer_retire_setup_links();

-- Setup links are for first-time enrollment only: retire any that are still
-- outstanding for addresses that already have a password.
delete from public.rcc_auth_verification v
  using public.rcc_auth_user u
  join public.rcc_auth_account a
    on a."userId" = u.id and a."providerId" = 'credential' and a.password is not null
  where v.identifier like 'magic-link:%'
    and strpos(lower(v.value), '"email":"' || lower(u.email) || '"') > 0;
