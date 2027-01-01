-- Run as the migration owner in one transaction, as migrate-officers.mjs does.
alter table public.ambassadors add column if not exists semester varchar;

update public.ambassadors
set semester = '2026-spring'
where semester is null;

alter table public.ambassadors alter column semester set not null;
alter table public.ambassadors drop constraint if exists ambassadors_semester_check;
alter table public.ambassadors
  add constraint ambassadors_semester_check check (semester ~ '^[0-9]{4}-(spring|fall)$');

alter table public.ambassadors drop constraint if exists ambassadors_pkey;
alter table public.ambassadors add constraint ambassadors_pkey primary key (student, team, semester);

insert into public.teams (name, description)
values
  ('Executive Board', 'The Executive Board oversees the organization''s vision, strategy, and operations. They lead team coordination, manage partnerships, and ensure all initiatives align with RCC''s mission and values!'),
  ('Workshops', 'The Workshops Committee organizes and facilitates engaging sessions that teach ethical, inclusive, and sustainable computing practices, while fostering collaboration among students from all majors!'),
  ('Case', 'The Case Competition Committee designs and hosts challenges that encourage participants to solve real-world tech ethics problems, promoting critical thinking, teamwork, and responsible innovation.'),
  ('Consulting', 'The Consulting Committee finds mission-aligned clients—such as nonprofits and socially responsible organizations—and works on real-world tech projects that apply ethical, inclusive computing principles.'),
  ('Industry', 'The Industry Committee connects with professionals and companies to organize panels, speaker events, and networking opportunities that give members insight into how responsible computing is practiced across all industries.'),
  ('Web Development', 'The Web Development committee designs and maintains ethical, accessible, and user-friendly websites that support the club''s mission and initiatives.'),
  ('Membership Outreach', 'The Membership Outreach committee promotes community engagement by recruiting new members, organizing social events, and fostering an inclusive community aligned with RCC''s values.'),
  ('Marketing', 'The Marketing Committee promotes the Responsible Computing Club through two sub-teams: Digital Marketing, which manages online content and outreach, and Graphic Design, which creates visual materials to support the club''s initiatives!'),
  ('Journalism', 'The Journalism Committee highlights RCC''s initiatives by promoting awareness of responsible computing through event recaps and regularly published blogs on the Mozilla Foundation platform.'),
  ('Growth Analytics', 'The Growth Analytics Committee tracks and analyzes RCC''s engagement data, designs surveys for feedback, and creates visual summaries to inform and improve club outreach and events.'),
  ('Finance', 'The Finance Committee supports RCC by organizing fundraisers, applying for grants, and assisting the treasurer with reimbursements and expense tracking.')
on conflict (name) do nothing;

create or replace view public.public_ambassadors_view with (security_invoker = false) as
select t.id as team_id, t.name as team_name, t.description as team_description,
       a.role, a.headshot_url, s.full_name, a.semester
from public.teams t
left join public.ambassadors a on a.team = t.id
left join public.students s on a.student = s.id;

grant select on public.public_ambassadors_view to anon, authenticated;


-- Table-level REVOKE leaves explicit column grants intact.
do $$
declare
  relation regclass;
  columns text;
begin
  for relation in select unnest(array['public.teams'::regclass, 'public.students'::regclass, 'public.ambassadors'::regclass]) loop
    select string_agg(quote_ident(attname), ', ') into columns
    from pg_attribute where attrelid = relation and attnum > 0 and not attisdropped;
    execute format('revoke all (%s) on %s from rcc_officer_runtime', columns, relation);
  end loop;
end
$$;

revoke all on public.teams from rcc_officer_runtime;
grant select (id, name, description) on public.teams to rcc_officer_runtime;

revoke all on public.students from rcc_officer_runtime;
grant select (id, full_name, preferred_email), insert (full_name, preferred_email), update (full_name)
  on public.students to rcc_officer_runtime;

revoke all on public.ambassadors from rcc_officer_runtime;
grant select (student, team, semester, role, headshot_url, linkedin_url),
  insert (student, team, semester, role, headshot_url, linkedin_url),
  update (team, semester, role, headshot_url, linkedin_url), delete
  on public.ambassadors to rcc_officer_runtime;

do $$
begin
  execute format(
    'grant usage on sequence %s to rcc_officer_runtime',
    pg_get_serial_sequence('public.students', 'id')
  );
end
$$;

drop policy if exists rcc_officer_team_read on public.teams;
create policy rcc_officer_team_read on public.teams
  for select to rcc_officer_runtime using (true);

drop policy if exists rcc_officer_student_read on public.students;
create policy rcc_officer_student_read on public.students
  for select to rcc_officer_runtime using (true);

drop policy if exists rcc_officer_student_insert on public.students;
create policy rcc_officer_student_insert on public.students
  for insert to rcc_officer_runtime with check (true);

drop policy if exists rcc_officer_student_update on public.students;
create policy rcc_officer_student_update on public.students
  for update to rcc_officer_runtime using (true) with check (true);

drop policy if exists rcc_officer_ambassador_runtime on public.ambassadors;
create policy rcc_officer_ambassador_runtime on public.ambassadors
  for all to rcc_officer_runtime using (true) with check (true);
