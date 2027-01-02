import { dashboardPath } from '@/lib/officers/dashboard-url';
import type { DashboardListing } from '@/lib/officers/listings';

export type StatusLabel = 'Published' | 'Draft' | 'Past' | 'Closed';

export const statusBadge: Record<StatusLabel, 'ws-accent' | 'ws-neutral'> = {
  Published: 'ws-accent',
  Draft: 'ws-neutral',
  Past: 'ws-neutral',
  Closed: 'ws-neutral',
};

/** Draft until published; a published listing whose last day has passed is Past (events) or Closed (opportunities). */
export function listingStatus(
  listing: Pick<DashboardListing, 'kind' | 'published' | 'start_date' | 'end_date'>,
  today: string
): StatusLabel {
  if (!listing.published) return 'Draft';
  const finalDate = listing.end_date ?? listing.start_date;
  if (finalDate && finalDate < today) return listing.kind === 'event' ? 'Past' : 'Closed';
  return 'Published';
}

/** Dashboard URL of a listing's page (`new` for a listing not created yet). */
export const listingHref = (kind: DashboardListing['kind'], id: number | 'new') =>
  dashboardPath(`/${kind === 'event' ? 'events' : 'opportunities'}/${id}`);

/** The list a listing belongs to. */
export const listingsHref = (kind: DashboardListing['kind']) =>
  kind === 'event' ? dashboardPath() : dashboardPath('?view=opportunities');
