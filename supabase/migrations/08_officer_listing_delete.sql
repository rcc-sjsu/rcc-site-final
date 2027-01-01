-- Run as the migration owner. Allows editors and admins (via the scoped
-- runtime role) to delete events and opportunities. RLS policy
-- rcc_officer_listing_runtime already allows FOR ALL to rcc_officer_runtime.
grant delete on public.rcc_listings to rcc_officer_runtime;
