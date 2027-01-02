import { ListingRoute, listingMetadata } from '../../../../officers/listing-route';

export const generateMetadata = listingMetadata('opportunity');

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return <ListingRoute kind="opportunity" params={params} />;
}
