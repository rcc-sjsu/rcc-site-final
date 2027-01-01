-- Match the exact write columns when repairing grants on an existing installation.
revoke insert, update on public.rcc_listings from rcc_officer_runtime;
revoke insert (id, event_details), update (id, event_details) on public.rcc_listings from rcc_officer_runtime;

-- Run as the migration owner. Enables officer cover images for events and
-- opportunities via a public-read Supabase Storage bucket. Writes go through
-- the authenticated server route using RCC_SUPABASE_SERVICE_ROLE_KEY only.

grant insert (kind, title, description, start_date, end_date, time_label, location, link, image_url, published),
  update (kind, title, description, start_date, end_date, time_label, location, link, image_url, published)
  on public.rcc_listings to rcc_officer_runtime;

do $$
begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values (
      'listing-images',
      'listing-images',
      true,
      5242880,
      array['image/png', 'image/jpeg', 'image/webp', 'image/avif']
    )
    on conflict (id) do update
      set public = true,
          file_size_limit = 5242880,
          allowed_mime_types = array['image/png', 'image/jpeg', 'image/webp', 'image/avif'];
  end if;
end
$$;
