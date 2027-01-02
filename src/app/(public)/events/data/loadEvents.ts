import { descriptionParagraphs } from '@/lib/officers/description';
import { queryPublicListings, type Listing } from '@/lib/officers/listings';
import { safeExternalUrl, safeListingImageUrl } from '@/lib/officers/url';
import events, { EVENT_KINDS, formatEvent, type EventKind, type RccEvent } from './Events';

/** Plain-text paragraphs of a (Markdown) listing description, for previews and metadata. */
export const splitListingDescription = descriptionParagraphs;

const optionalText = (value: unknown) => (typeof value === 'string' && value.trim() ? value : undefined);

/**
 * Maps a published event listing to the public event shape. `event_details`
 * is free-form JSON, so every field is type-checked before it is rendered.
 */
export function listingToEvent(listing: Listing): RccEvent | null {
  if (listing.kind !== 'event' || !listing.start_date) return null;

  const details: Record<string, unknown> =
    listing.event_details && typeof listing.event_details === 'object' && !Array.isArray(listing.event_details)
      ? listing.event_details
      : {};
  const kind = EVENT_KINDS.includes(details.kind as EventKind) ? (details.kind as EventKind) : 'Event';
  const highlights = Array.isArray(details.highlights)
    ? details.highlights.filter((item): item is string => typeof item === 'string' && item.trim() !== '')
    : [];
  const end = listing.end_date && listing.end_date > listing.start_date ? listing.end_date : undefined;

  return formatEvent({
    id: optionalText(details.id) ?? `listing-${listing.id}`,
    kind,
    team: optionalText(details.team) ?? '',
    partners: optionalText(details.partners),
    highlights: highlights.length ? highlights : undefined,
    zoomURL: safeExternalUrl(optionalText(details.zoomURL)) ?? undefined,
    tentative: details.tentative === true ? true : undefined,
    title: listing.title,
    start: listing.start_date,
    end,
    time: listing.time_label || undefined,
    location: listing.location || undefined,
    description: listing.description ? splitListingDescription(listing.description) : undefined,
    descriptionMarkdown: listing.description.trim() || undefined,
    rsvpURL: safeExternalUrl(listing.link) ?? undefined,
    imageURL: safeListingImageUrl(listing.image_url) ?? undefined,
  });
}

/**
 * Events for the public site, sorted by start date. Uses the built-in fall
 * schedule when the officer database is not configured or is unavailable,
 * so /events and the home page never fail because of the database.
 */
export async function loadEvents(): Promise<RccEvent[]> {
  if (!process.env.RCC_DATABASE_URL) return events;

  let listings: Listing[];
  try {
    listings = await queryPublicListings('event');
  } catch {
    // Driver errors can include connection details.
    console.error('Public event listings are unavailable; showing the built-in schedule.');
    return events;
  }

  return listings
    .map(listingToEvent)
    .filter((event): event is RccEvent => event !== null)
    .sort((a, b) => a.start.localeCompare(b.start));
}
