import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { requireOfficerAccess } from '@/lib/officers/access';
import { officerListing, type DashboardListing } from '@/lib/officers/listings';
import { isSupabaseUploadConfigured } from '@/lib/officers/storage';
import ListingEditor from './ListingEditor';

type Params = Promise<{ id: string }>;

/** `new`, or a listing id the database could hold (anything else is a 404 without a query). */
function parseId(id: string): number | 'new' | null {
  if (id === 'new') return 'new';
  if (!/^[1-9]\d{0,9}$/.test(id) || Number(id) > 2147483647) return null;
  return Number(id);
}

const sectionLabel = (kind: DashboardListing['kind']) => (kind === 'event' ? 'Events' : 'Opportunities');

export function listingMetadata(kind: DashboardListing['kind']) {
  return async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
    const id = parseId((await params).id);
    if (id === 'new') return { title: `New ${kind === 'event' ? 'event' : 'opportunity'} · RCC Workspace` };
    if (id === null) return { title: `${sectionLabel(kind)} · RCC Workspace` };
    await requireOfficerAccess();
    const listing = await officerListing(kind, id);
    return { title: `${listing?.title || sectionLabel(kind)} · RCC Workspace` };
  };
}

/** Server half of the dashboard's /events/[id] and /opportunities/[id] pages. */
export async function ListingRoute({ kind, params }: { kind: DashboardListing['kind']; params: Params }) {
  const [, { id: rawId }] = await Promise.all([requireOfficerAccess(), params]);
  const id = parseId(rawId);
  if (id === null) notFound();

  if (id === 'new') {
    return <ListingEditor key="new" kind={kind} listing={null} uploadEnabled={isSupabaseUploadConfigured()} />;
  }

  const listing = await officerListing(kind, id);
  if (!listing) notFound();
  return <ListingEditor key={listing.id} kind={kind} listing={listing} uploadEnabled={isSupabaseUploadConfigured()} />;
}
