import { ListingRoute, listingMetadata } from '../../../../officers/listing-route';

export const generateMetadata = listingMetadata('event');

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return <ListingRoute kind="event" params={params} />;
}
