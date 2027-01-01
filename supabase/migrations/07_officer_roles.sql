-- Run as the migration owner. Adds the 'visitor' role, lets admins manage
-- roles for non-protected accounts, and guarantees om.shah@sjsu.edu and
-- rcc.sjsu@gmail.com remain admins and cannot be demoted or revoked.

alter table public.rcc_editors drop constraint if exists rcc_editors_role_check;
alter table public.rcc_editors
  add constraint rcc_editors_role_check check (role in ('admin', 'editor', 'visitor'));

insert into public.rcc_editors (email, role)
values
  ('om.shah@sjsu.edu', 'admin'),
  ('rcc.sjsu@gmail.com', 'admin')
on conflict (email) do update set role = 'admin';

alter table public.rcc_editors drop constraint if exists rcc_editors_protected_admins;
alter table public.rcc_editors
  add constraint rcc_editors_protected_admins
  check (email not in ('om.shah@sjsu.edu', 'rcc.sjsu@gmail.com') or role = 'admin');

-- Allow runtime to insert/update roles and remove non-protected accounts.
-- email remains immutable because UPDATE is granted on role only (which also
-- satisfies PostgreSQL's UPDATE privilege requirement for SELECT FOR SHARE).
revoke insert (email), update (email), delete on public.rcc_editors from rcc_officer_runtime;
grant insert (email, role), update (role), delete on public.rcc_editors to rcc_officer_runtime;

drop policy if exists rcc_officer_editor_insert on public.rcc_editors;
drop policy if exists rcc_officer_editor_delete on public.rcc_editors;
drop policy if exists rcc_officer_editor_lock on public.rcc_editors;
drop policy if exists rcc_officer_editor_update on public.rcc_editors;

create policy rcc_officer_editor_insert on public.rcc_editors
  for insert to rcc_officer_runtime
  with check (
    role in ('admin', 'editor', 'visitor')
    and (email not in ('om.shah@sjsu.edu', 'rcc.sjsu@gmail.com') or role = 'admin')
  );

-- USING (true) keeps SELECT ... FOR SHARE working for protected admins while
-- WITH CHECK prevents demoting them or changing their row.
create policy rcc_officer_editor_update on public.rcc_editors
  for update to rcc_officer_runtime
  using (true)
  with check (
    role in ('admin', 'editor', 'visitor')
    and email not in ('om.shah@sjsu.edu', 'rcc.sjsu@gmail.com')
  );

create policy rcc_officer_editor_delete on public.rcc_editors
  for delete to rcc_officer_runtime
  using (email not in ('om.shah@sjsu.edu', 'rcc.sjsu@gmail.com'));
