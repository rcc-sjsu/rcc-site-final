-- Keep the public API at the site's default four calendar semesters, including
-- the current semester. The application's RCC_AMBASSADOR_SEMESTER_LIMIT is
-- independent of this fixed SQL window. Fall starts August 1 in Pacific time.
create or replace view public.public_ambassadors_view with (security_invoker = false) as
with semester_window as (
  select extract(year from pacific_date)::integer * 2
    + (extract(month from pacific_date) >= 8)::integer as current_semester
  from (select current_timestamp at time zone 'America/Los_Angeles' as pacific_date) local_date
)
select t.id as team_id, t.name as team_name, t.description as team_description,
       a.role, a.headshot_url, s.full_name, a.semester
from public.teams t
join public.ambassadors a on a.team = t.id
join public.students s on a.student = s.id
cross join semester_window w
where (left(a.semester, 4)::integer * 2 + (right(a.semester, 4) = 'fall')::integer)
  between w.current_semester - 3 and w.current_semester;

comment on view public.public_ambassadors_view is
  'RCC public roster: four Pacific semesters through the current semester (migration 13).';
revoke all on public.public_ambassadors_view from public, anon, authenticated;

-- Table-level REVOKE leaves explicit column grants intact.
do $$
declare
  relation regclass;
  columns text;
begin
  for relation in select unnest(array['public.public_ambassadors_view'::regclass]) loop
    select string_agg(quote_ident(attname), ', ') into columns
    from pg_attribute where attrelid = relation and attnum > 0 and not attisdropped;
    execute format('revoke all (%s) on %s from public, anon, authenticated', columns, relation);
  end loop;
end
$$;

grant select on public.public_ambassadors_view to anon, authenticated;
