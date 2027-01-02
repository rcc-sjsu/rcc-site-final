import { and, eq, gte, isNull, or, sql } from 'drizzle-orm';
import { pacificToday } from './dates';
import { officerDatabase } from './db';
import { listings } from './schema';
import { safeListingImageUrl } from './url';

export type Listing = typeof listings.$inferSelect;

/**
 * Published listings for the public site. Throws on database errors; use
 * publicListings unless the caller has its own fallback.
 */
export async function queryPublicListings(kind: Listing['kind'], now = new Date()): Promise<Listing[]> {
  if (!process.env.RCC_DATABASE_URL) return [];
  const dateFilter =
    kind === 'opportunity' ? or(isNull(listings.end_date), gte(listings.end_date, pacificToday(now))) : undefined;

  const rows = await officerDatabase()
    .select()
    .from(listings)
    .where(and(eq(listings.kind, kind), eq(listings.published, true), dateFilter))
    .orderBy(sql`coalesce(${listings.start_date}, ${listings.end_date})`, listings.id);

  // Cover images render on public pages; drop any URL the image pipeline
  // cannot serve rather than letting one listing break the page.
  return rows.map((row) => ({ ...row, image_url: safeListingImageUrl(row.image_url) ?? '' }));
}

/**
 * Published listings for the public site, or an empty list when the database
 * is unreachable or misconfigured, so public pages keep rendering.
 */
export async function publicListings(kind: Listing['kind']): Promise<Listing[]> {
  try {
    return await queryPublicListings(kind);
  } catch {
    // Driver errors can include connection details.
    console.error(`Public ${kind} listings are unavailable.`);
    return [];
  }
}

const listingDisplayColumns = {
  id: listings.id,
  kind: listings.kind,
  title: listings.title,
  description: listings.description,
  start_date: listings.start_date,
  end_date: listings.end_date,
  time_label: listings.time_label,
  location: listings.location,
  link: listings.link,
  image_url: listings.image_url,
  published: listings.published,
};

export type DashboardListing = Pick<Listing, keyof typeof listingDisplayColumns>;

export async function officerListings(kind: Listing['kind']): Promise<DashboardListing[]> {
  return officerDatabase()
    .select(listingDisplayColumns)
    .from(listings)
    .where(eq(listings.kind, kind))
    .orderBy(sql`coalesce(${listings.start_date}, ${listings.end_date}) desc nulls last`, sql`${listings.id} desc`);
}

/** Whether any listing (draft or published) uses this cover image URL. */
export async function isListingImageReferenced(url: string) {
  const [row] = await officerDatabase()
    .select({ id: listings.id })
    .from(listings)
    .where(eq(listings.image_url, url))
    .limit(1);
  return Boolean(row);
}

/** One listing for its dashboard page, or null if it doesn't exist. */
export async function officerListing(kind: Listing['kind'], id: number): Promise<DashboardListing | null> {
  const [row] = await officerDatabase()
    .select(listingDisplayColumns)
    .from(listings)
    .where(and(eq(listings.kind, kind), eq(listings.id, id)))
    .limit(1);
  return row ?? null;
}
