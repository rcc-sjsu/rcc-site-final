-- Supabase's default privileges grant every privilege on new public objects to
-- anon and authenticated. The ambassadors view is a multi-table join (not
-- auto-updatable), but keep the grants to exactly what the public page needs.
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
