create table if not exists public.rcc_auth_user (
  id text primary key,
  name text not null,
  email text not null unique,
  "emailVerified" boolean not null,
  image text,
  "createdAt" timestamptz not null,
  "updatedAt" timestamptz not null
);

create table if not exists public.rcc_auth_session (
  id text primary key,
  "expiresAt" timestamptz not null,
  token text not null unique,
  "createdAt" timestamptz not null,
  "updatedAt" timestamptz not null,
  "ipAddress" text,
  "userAgent" text,
  "userId" text not null references public.rcc_auth_user(id) on delete cascade
);

create table if not exists public.rcc_auth_account (
  id text primary key,
  "accountId" text not null,
  "providerId" text not null,
  "userId" text not null references public.rcc_auth_user(id) on delete cascade,
  "accessToken" text,
  "refreshToken" text,
  "idToken" text,
  "accessTokenExpiresAt" timestamptz,
  "refreshTokenExpiresAt" timestamptz,
  scope text,
  password text,
  "createdAt" timestamptz not null,
  "updatedAt" timestamptz not null,
  unique ("providerId", "accountId")
);

create table if not exists public.rcc_auth_verification (
  id text primary key,
  identifier text not null,
  value text not null,
  "expiresAt" timestamptz not null,
  "createdAt" timestamptz not null,
  "updatedAt" timestamptz not null
);

create table if not exists public.rcc_auth_rate_limit (
  id text primary key,
  key text not null unique,
  count integer not null,
  "lastRequest" bigint not null
);

create index if not exists "rcc_auth_session_userId_idx" on public.rcc_auth_session ("userId");
create index if not exists "rcc_auth_account_userId_idx" on public.rcc_auth_account ("userId");
create index if not exists "rcc_auth_verification_identifier_idx" on public.rcc_auth_verification (identifier);

create table if not exists public.rcc_editors (
  email text primary key check (email = lower(trim(email))),
  role text not null default 'editor' check (role in ('admin', 'editor'))
);

-- Seed only on creation. Reapplying hardening must preserve later deletions.
do $$
begin
  if to_regclass('public.rcc_listings') is null then
create table public.rcc_listings (
  id integer generated always as identity primary key,
  kind text not null check (kind in ('event', 'opportunity')),
  title text not null,
  description text not null default '',
  start_date date,
  end_date date,
  time_label text not null default '',
  location text not null default '',
  link text not null default '',
  image_url text not null default '',
  event_details jsonb not null default '{}',
  published boolean not null default false,
  check (kind <> 'event' or start_date is not null),
  check (kind <> 'opportunity' or start_date is null),
  check (start_date is null or end_date is null or end_date >= start_date)
);

insert into public.rcc_listings
  (kind, title, start_date, end_date, time_label, location, description, link, image_url, event_details, published)
values
  ('event', 'RCC Tabling: CS Club Fair', '2026-09-02', null, '2:00–5:00 PM', 'MQH 226/227', '', '', '', '{"id":"tabling-cs-club-fair","kind":"Tabling","team":"Membership Outreach","tentative":true}', true),
  ('event', 'RCC Tabling', '2026-09-03', null, '10:00 AM–2:00 PM', '7th Street', '', '', '', '{"id":"tabling-7th-street","kind":"Tabling","team":"Membership Outreach"}', true),
  ('event', 'RCC Tabling: Student Organization Fair', '2026-09-08', null, '10:00–11:45 AM', '7th Street', '', '', '', '{"id":"tabling-student-org-fair","kind":"Tabling","team":"Membership Outreach"}', true),
  ('event', 'RCC General Meeting & FY27 Recruitment Info Session', '2026-09-08', null, '5:00–6:00 PM', 'DHC', 'RCC''s first general meeting of the year, where students learn what the club does, meet the team, and hear about the roles we''re recruiting for across all teams.', 'https://forms.gle/bwCfn7CvZrPGz5QX7', '', '{"id":"september-general-meeting","kind":"Meeting","team":"E-Board","zoomURL":"https://sjsu.zoom.us/j/87083504688?pwd=hCekgtuccIquopgx1ccoqIwmYgPasf.1"}', true),
  ('event', 'RCC Social', '2026-09-09', null, '5:00–6:00 PM', 'MLK 225', 'An RCC social featuring a Brooklyn Nine-Nine watch party, cyber ethics trivia, and data privacy discussions over snacks.', 'https://forms.gle/J5vso54nn5ukpnwq6', '', '{"id":"september-social","kind":"Social","team":"Membership Outreach","zoomURL":"https://sjsu.zoom.us/j/4104203104"}', true),
  ('event', 'RCC Resume Workshop', '2026-09-10', null, '5:00–6:00 PM', 'Clark Hall, 1st Floor', 'Learn how to build a resume with AI and how applicant tracking systems (ATS) work.', 'https://forms.gle/RNn61UqmPgEQxEMs9', '', '{"id":"resume-workshop","kind":"Workshop","team":"Workshops","zoomURL":"https://sjsu.zoom.us/j/84107419730"}', true),
  ('event', 'RCC Tabling: College of Engineering Club Fair', '2026-09-14', null, '12:00–2:00 PM', '7th Street', '', '', '', '{"id":"tabling-engineering-club-fair","kind":"Tabling","team":"Membership Outreach"}', true),
  ('event', 'ServiceNow Event Tour', '2026-09-15', null, '3:00–5:00 PM', 'ServiceNow HQ', '', '', '', '{"id":"servicenow-tour","kind":"Tour","team":"E-Board","partners":"ServiceNow"}', true),
  ('event', 'Discord Game Night', '2026-09-17', null, '7:00–8:00 PM', 'Discord (online)', '', '', '', '{"id":"discord-game-night","kind":"Social","team":"E-Board"}', true),
  ('event', 'Digital Career Edge Networking Event', '2026-09-21', null, '5:30–7:00 PM', 'Clark Hall Career Hub', '', 'https://docs.google.com/forms/d/e/1FAIpQLSc0dH80duGPaKObg3K6hBV1BoVPpNxXOc9L-B4T9Dm-k4PpBA/viewform', '', '{"id":"digital-career-edge","kind":"Networking","team":"E-Board","partners":"Career Center and other clubs"}', true),
  ('event', 'NETS x RCC Industry Talk', '2026-09-25', null, '12:00–1:30 PM', 'SU 3B', '', '', '', '{"id":"nets-industry-talk","kind":"Talk","team":"E-Board","partners":"NETS"}', true),
  ('event', 'Data Analysis & Bias Workshop', '2026-09-30', null, '5:00–6:30 PM', 'DHC, MLK Library', 'A beginner-friendly data analysis workshop using Python tools such as Pandas and NumPy to explore datasets and spot potential bias.

Through guided exercises you''ll analyze datasets, identify patterns and disparities, and discuss how data quality and representation shape technology, and what responsible, equitable data-driven decisions look like.', 'https://docs.google.com/forms/d/e/1FAIpQLSeGcyxiCG7ZEVPR_lo3wxKVKKvHom_wRVl0iwnQMrcBMe0tLg/viewform', '', '{"id":"data-bias-workshop","kind":"Workshop","team":"Workshops","partners":"NSDC Club","zoomURL":"https://sjsu.zoom.us/j/84265597361"}', true),
  ('event', 'RCC October General Meeting', '2026-10-06', null, '', '', '', '', '', '{"id":"october-general-meeting","kind":"Meeting","team":"E-Board"}', true),
  ('event', 'Public Interest Technology: Designing a Meaningful Career', '2026-10-14', null, '1:00–3:00 PM', 'ISB 874, SJSU', 'What does it look like to build a career in technology that is both meaningful and sustainable? Join the College of Humanities and the Arts, the Career Center, and RCC for an interactive Public Interest Technology (PIT) program exploring how students can use technology and their careers to serve the public good.

No prior knowledge of public interest technology is required. Come ready to explore, connect, and think differently about what your future career could look like!', 'https://docs.google.com/forms/d/e/1FAIpQLSentbjN7_23aQ_lvS3Wf5EnvmoMS3U3T7Z928WQrTKu3KdUAQ/viewform', '', '{"id":"public-interest-technology","kind":"Workshop","team":"E-Board","partners":"College of Humanities and the Arts, Career Center","highlights":["Lunch and informal networking with faculty, staff, and students","PIT-UN broadcast and discussion","Interactive “Design Your Career” activity","Careers that combine technology, community impact, and your personal interests"]}', true),
  ('event', 'Open Source AI: Building Reliable AI Systems', '2026-10-19', null, '5:00–7:30 PM', 'Clark Hall 102 (Elevate Career Hub), SJSU', 'For developers and students interested in building reliable AI applications. Bring your laptop for hands-on time, or just listen in, network, and learn from IBM''s experts.', 'https://luma.com/i3mb5jw6', '', '{"id":"open-source-ai","kind":"Talk","team":"E-Board","partners":"Career Center, IBM","highlights":["5:00 PM · Networking","Mellea: a Python library for interacting reliably with LLMs (Basel Shbita)","AI Safety: building responsible, safe AI apps with TrustyAI (Muneeza Azmat)","Bob: an agentic AI development partner (James Busche & team)","Docling: getting your documents ready for gen AI (Ming Zhao, Eduardo Monich Fronza)","7:00 PM · Networking"]}', true),
  ('event', 'SpartHill Hacks 2026: AI for Sustainable Impact', '2026-10-23', '2026-10-24', '8:00 AM–5:00 PM', 'Spartan Complex (SPX)', 'Join SJSU × Foothill for a 30+ hour, cross-disciplinary hackathon where students from every major team up to build AI solutions that help the planet. No experience required, just curiosity, creativity, and a drive to make an impact.

Open to all college students: coders, designers, storytellers, policy thinkers, and anyone excited about AI and sustainability. Free to attend.', 'https://docs.google.com/forms/d/e/1FAIpQLSdedLJKQasLvAPpdRpQzqng6gl7GHxl-nRemhwxUrZvNKkGMQ/viewform', '', '{"id":"sparthill-hacks","kind":"Hackathon","team":"E-Board","partners":"Career Center, Foothill College","highlights":["Build projects across five sustainability impact tracks","Collaborate with students across disciplines","Learn from educators and industry partners","Leave with portfolio-ready, real-world work"]}', true),
  ('event', 'Spartan Fright Night', '2026-10-26', null, '6:00–9:00 PM', '7th Street Plaza, Event Center, Student Wellness Center, and SRAC', 'Join RCC at Spartan Fright Night, SJSU''s campus-wide Halloween celebration! Stop by our interactive Halloween-themed activity exploring AI, technology, and responsible computing.

Enjoy free food, a haunted house, live performances, costume contests, prizes, and more across campus. No RSVP needed.', '', '', '{"id":"spartan-fright-night","kind":"Social","team":"E-Board","partners":"Student Involvement"}', true),
  ('event', 'RCC November General Meeting + Friendsgiving', '2026-11-03', null, '5:00–7:00 PM', 'CV2 MPR', '', '', '', '{"id":"november-general-meeting","kind":"Meeting","team":"E-Board"}', true),
  ('event', 'Careers in Responsible Computing Panel', '2026-11-10', null, '5:00–7:00 PM', 'Clark Hall Career Hub', 'An in-person panel on careers in responsible computing: learn how to break into the field, get your questions answered, and enjoy free pizza and networking.', 'https://docs.google.com/forms/d/e/1FAIpQLSep5Kg9GxKiEMqJspnAXa3Q11pnVD0zHD6c2kGhVsJQFuZqNQ/viewform', '', '{"id":"careers-in-responsible-computing","kind":"Panel","team":"Industry"}', true),
  ('event', 'City of San José AI Panel', '2026-11-17', null, '12:00–2:00 PM', 'City of San José (venue TBA)', '', '', '', '{"id":"city-of-san-jose-ai-panel","kind":"Panel","team":"E-Board","partners":"City of San José"}', true);
  end if;
end
$$;

alter table public.rcc_auth_user enable row level security;
alter table public.rcc_auth_session enable row level security;
alter table public.rcc_auth_account enable row level security;
alter table public.rcc_auth_verification enable row level security;
alter table public.rcc_auth_rate_limit enable row level security;
alter table public.rcc_editors enable row level security;
alter table public.rcc_listings enable row level security;

revoke all on public.rcc_auth_user, public.rcc_auth_session, public.rcc_auth_account,
  public.rcc_auth_verification, public.rcc_auth_rate_limit, public.rcc_editors, public.rcc_listings
  from public, anon, authenticated, service_role;

-- Table-level REVOKE leaves explicit column grants intact.
do $$
declare
  relation regclass;
  columns text;
begin
  for relation in select unnest(array['public.rcc_auth_user'::regclass, 'public.rcc_auth_session'::regclass, 'public.rcc_auth_account'::regclass, 'public.rcc_auth_verification'::regclass, 'public.rcc_auth_rate_limit'::regclass, 'public.rcc_editors'::regclass, 'public.rcc_listings'::regclass]) loop
    select string_agg(quote_ident(attname), ', ') into columns
    from pg_attribute where attrelid = relation and attnum > 0 and not attisdropped;
    execute format('revoke all (%s) on %s from public, anon, authenticated, service_role', columns, relation);
  end loop;
end
$$;
