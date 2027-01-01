/** Content-only skeleton: the shell (sidebar / top bar) stays mounted from dashboard/layout.tsx. */
export default function DashboardLoading() {
  const bar = 'rounded bg-ws-selected motion-safe:animate-pulse';
  return (
    <div aria-busy="true">
      <p role="status" className="sr-only">
        Loading…
      </p>
      <div aria-hidden>
        <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
          <div className="grid gap-2">
            <div className={`h-6 w-32 ${bar}`} />
            <div className={`h-3.5 w-72 max-w-full ${bar}`} />
          </div>
          <div className="flex gap-2">
            <div className={`h-9 w-28 rounded-[var(--ws-radius)] ${bar}`} />
            <div className={`h-9 w-28 rounded-[var(--ws-radius)] ${bar}`} />
          </div>
        </div>
        <div className="ws-panel">
          <div className="flex items-center justify-between gap-3 border-b border-ws-border bg-ws-subtle p-2">
            <div className={`h-9 w-72 max-w-full rounded-[var(--ws-radius)] ${bar}`} />
            <div className={`hidden h-8 w-64 rounded-[var(--ws-radius)] sm:block ${bar}`} />
          </div>
          <div className="divide-y divide-ws-border">
            {Array.from({ length: 6 }, (_, index) => (
              <div key={index} className="flex items-center gap-3 px-4 py-3">
                <div className="size-2 shrink-0 rounded-full bg-ws-border-strong" />
                <div className={`h-3.5 ${index % 2 ? 'w-2/5' : 'w-1/3'} ${bar}`} />
                <div className={`ml-auto hidden h-3 w-24 md:block ${bar}`} />
                <div className={`hidden h-3 w-32 md:block ${bar}`} />
                <div className={`h-5 w-16 ${bar}`} />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
