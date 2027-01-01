-- Provision the ambassador tables for projects that did not run 00–03.
-- Officer-managed students use the officer workspace for data entry.
create table if not exists public.students (
  id bigint generated always as identity primary key,
  full_name varchar not null,
  preferred_name varchar,
  family_name varchar,
  preferred_email varchar unique not null,
  school_email varchar unique,
  phone varchar(32),
  pronouns varchar(50),
  major varchar,
  discord_username varchar unique,
  expected_graduation date,
  is_member boolean default false
);

create table if not exists public.teams (
  id bigint generated always as identity primary key,
  name varchar unique not null,
  description text
);

create table if not exists public.ambassadors (
  student bigint references public.students (id) on delete cascade,
  team bigint references public.teams (id) on delete cascade,
  role varchar not null,
  linkedin_url varchar,
  headshot_url varchar,
  primary key (student, team)
);

alter table public.students enable row level security;
alter table public.teams enable row level security;
alter table public.ambassadors enable row level security;

revoke all on public.students, public.teams, public.ambassadors from public, anon, authenticated;

-- Table-level REVOKE leaves explicit column grants intact.
do $$
declare
  relation regclass;
  columns text;
begin
  for relation in select unnest(array['public.students'::regclass, 'public.teams'::regclass, 'public.ambassadors'::regclass]) loop
    select string_agg(quote_ident(attname), ', ') into columns
    from pg_attribute where attrelid = relation and attnum > 0 and not attisdropped;
    execute format('revoke all (%s) on %s from public, anon, authenticated', columns, relation);
  end loop;
end
$$;
