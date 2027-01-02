/** Loading state for a listing page: breadcrumb, cover, title and a few property rows. */
export default function ListingPageSkeleton() {
  const bar = 'rounded bg-ws-selected motion-safe:animate-pulse';
  return (
    <div aria-busy="true">
      <p role="status" className="sr-only">
        Loading…
      </p>
      <div aria-hidden>
        <div className="mb-6 flex items-center justify-between gap-3">
          <div className={`h-4 w-48 ${bar}`} />
          <div className="flex gap-2">
            <div className={`h-9 w-24 rounded-[var(--ws-radius)] ${bar}`} />
            <div className={`h-9 w-24 rounded-[var(--ws-radius)] ${bar}`} />
          </div>
        </div>
        <div className={`mb-6 h-20 rounded-[var(--ws-radius-lg)] ${bar}`} />
        <div className="mx-auto grid max-w-3xl gap-3">
          <div className={`h-9 w-2/3 ${bar}`} />
          <div className="mt-3 grid gap-3">
            {Array.from({ length: 4 }, (_, index) => (
              <div key={index} className="flex gap-4">
                <div className={`h-4 w-28 ${bar}`} />
                <div className={`h-4 ${index % 2 ? 'w-1/4' : 'w-1/3'} ${bar}`} />
              </div>
            ))}
          </div>
          <div className={`mt-6 h-4 w-full ${bar}`} />
          <div className={`h-4 w-5/6 ${bar}`} />
        </div>
      </div>
    </div>
  );
}
