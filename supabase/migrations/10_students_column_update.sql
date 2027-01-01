-- Run as the migration owner. Migration 03 lets an authenticated student
-- update every column of their own row, including is_member and the
-- auth_user_id link. Limit self-service updates to profile fields; the
-- membership flag, row link, and sign-in emails stay owner-managed.
-- No-op where the students table or Supabase's authenticated role is absent.
do $$
declare
  columns text;
begin
  if to_regclass('public.students') is not null
     and exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke update on public.students from authenticated;
    select string_agg(quote_ident(attname), ', ') into columns
    from pg_attribute where attrelid = 'public.students'::regclass and attnum > 0 and not attisdropped;
    execute format('revoke update (%s) on public.students from authenticated', columns);
    grant update (
      full_name,
      preferred_name,
      family_name,
      phone,
      pronouns,
      major,
      discord_username,
      expected_graduation
    ) on public.students to authenticated;
  end if;
end
$$;
