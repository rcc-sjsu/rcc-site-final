'use client';

import { dashboardPath } from '@/lib/officers/dashboard-url';
import { useEffect, useRef } from 'react';
import { AlertTriangle, House, RotateCcw } from 'lucide-react';
import { Button, LinkButton } from '@/components/ui/button';

export default function DashboardError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const headingRef = useRef<HTMLHeadingElement>(null);

  // announce the failure and give keyboard users a starting point
  useEffect(() => headingRef.current?.focus(), []);

  return (
    <div className="grid place-items-center py-10">
      <div role="alert" className="ws-panel w-full max-w-md p-6">
        <span className="flex size-9 items-center justify-center rounded-[var(--ws-radius)] border border-ws-danger-border bg-ws-danger-subtle text-ws-danger">
          <AlertTriangle aria-hidden className="size-[18px]" />
        </span>
        <h1 ref={headingRef} tabIndex={-1} className="mt-4 text-base font-semibold text-ws-text outline-none">
          This view couldn’t load
        </h1>
        <p className="mt-1 text-[13px] leading-5 text-ws-muted">
          Something went wrong while loading this page’s data. Try again in a moment. If it keeps happening, sign in
          again or contact a site admin.
        </p>
        {error.digest && (
          <p className="mt-3 text-xs text-ws-muted">
            Reference: <code>{error.digest}</code>
          </p>
        )}
        <div className="mt-5 flex flex-wrap gap-2">
          <Button variant="ws-primary" size="ws" onClick={reset}>
            <RotateCcw aria-hidden /> Try again
          </Button>
          <LinkButton href={dashboardPath('/sign-in')} variant="ws-secondary" size="ws">
            Sign in again
          </LinkButton>
          <LinkButton href="/" variant="ws-ghost" size="ws">
            <House aria-hidden /> Website home
          </LinkButton>
        </div>
      </div>
    </div>
  );
}
