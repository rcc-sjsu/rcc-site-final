-- Retire the Visitor role. Every Visitor becomes an Editor, and from now on a
-- member is either an Admin or an Editor.

update public.rcc_editors set role = 'editor' where role = 'visitor';

alter table public.rcc_editors drop constraint if exists rcc_editors_role_check;
alter table public.rcc_editors
  add constraint rcc_editors_role_check check (role in ('admin', 'editor'));

-- Same policies as migration 07, without 'visitor'.
drop policy if exists rcc_officer_editor_insert on public.rcc_editors;
drop policy if exists rcc_officer_editor_update on public.rcc_editors;

create policy rcc_officer_editor_insert on public.rcc_editors
  for insert to rcc_officer_runtime
  with check (
    role in ('admin', 'editor')
    and (email not in ('om.shah@sjsu.edu', 'rcc.sjsu@gmail.com') or role = 'admin')
  );

-- USING (true) keeps SELECT ... FOR SHARE working for protected admins while
-- WITH CHECK prevents demoting them or changing their row.
create policy rcc_officer_editor_update on public.rcc_editors
  for update to rcc_officer_runtime
  using (true)
  with check (
    role in ('admin', 'editor')
    and email not in ('om.shah@sjsu.edu', 'rcc.sjsu@gmail.com')
  );
