-- Save and discard acquire the same per-image row lock. A committed discard
-- marker must survive storage failure, retries, and any later attempts to save.
create table if not exists public.rcc_officer_image_guards (
  object_id uuid primary key,
  discarded boolean not null default false
);
alter table public.rcc_officer_image_guards enable row level security;
revoke all on public.rcc_officer_image_guards from public, anon, authenticated, service_role, rcc_officer_runtime;
grant select, insert (object_id), update (discarded)
  on public.rcc_officer_image_guards to rcc_officer_runtime;

drop policy if exists rcc_officer_image_guard_runtime on public.rcc_officer_image_guards;
create policy rcc_officer_image_guard_runtime on public.rcc_officer_image_guards
  for all to rcc_officer_runtime using (true) with check (true);

-- Uploads use a unique UUID as the object filename. Identify it independently
-- of the hostname, path encoding, query string, or fragment so URL aliases in
-- existing listings and headshots participate in the same guard.
create or replace function public.rcc_officer_image_id(image_url text)
returns uuid
language plpgsql immutable strict parallel safe
set search_path = pg_catalog
as $$
declare
  image_path text := split_part(split_part(image_url, '?', 1), '#', 1);
  escape text[];
  byte integer;
begin
  for escape in select regexp_matches(image_path, '%([0-9a-fA-F]{2})', 'g') loop
    byte := get_byte(decode(escape[1], 'hex'), 0);
    if byte between 1 and 127 then
      image_path := replace(image_path, '%' || escape[1], chr(byte));
    end if;
  end loop;
  return substring(image_path from '/(?:event|opportunity|ambassador)/([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})\.(?:png|jpg|webp|avif)$')::uuid;
end
$$;

create or replace function public.rcc_guard_officer_image()
returns trigger
language plpgsql
set search_path = pg_catalog
as $$
declare
  image_id uuid := public.rcc_officer_image_id(to_jsonb(new) ->> tg_argv[0]);
begin
  if image_id is not null then
    insert into public.rcc_officer_image_guards as guard (object_id) values (image_id)
      on conflict (object_id) do update set discarded = guard.discarded
      where not guard.discarded;
    if not found then
      raise exception using errcode = '23514', message = 'This image was discarded. Upload it again.';
    end if;
  end if;
  return new;
end
$$;

revoke all on function public.rcc_officer_image_id(text), public.rcc_guard_officer_image()
  from public, anon, authenticated, service_role;
grant execute on function public.rcc_officer_image_id(text) to rcc_officer_runtime;

drop trigger if exists rcc_guard_listing_image on public.rcc_listings;
create trigger rcc_guard_listing_image before insert or update of image_url on public.rcc_listings
  for each row execute function public.rcc_guard_officer_image('image_url');

drop trigger if exists rcc_guard_ambassador_image on public.ambassadors;
create trigger rcc_guard_ambassador_image before insert or update of headshot_url on public.ambassadors
  for each row execute function public.rcc_guard_officer_image('headshot_url');
