import { dashboardPath } from '@/lib/officers/dashboard-url';
import { Suspense } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import type { OfficerRole } from '@/lib/officers/email';
import AccountMenu from './AccountMenu';
import MobileNav from './MobileNav';
import WorkspaceNav, { CurrentViewLabel } from './WorkspaceNav';

/**
 * Persistent workspace chrome (rendered by dashboard/layout.tsx so it survives view changes): sidebar on desktop,
 * a sticky top bar + drawer on phones, and the <main> landmark for the active view.
 */
export default function WorkspaceShell({
  role,
  email,
  name,
  image,
  children,
}: {
  role: OfficerRole;
  email: string;
  name?: string | null;
  image?: string | null;
  children: React.ReactNode;
}) {
  const nav = (
    <Suspense>
      <WorkspaceNav role={role} email={email} name={name} image={image} />
    </Suspense>
  );

  return (
    <div className="min-h-svh bg-ws-surface md:grid md:grid-cols-[var(--ws-sidebar-width)_minmax(0,1fr)]">
      <a
        href="#workspace-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-[var(--ws-radius)] focus:border focus:border-ws-border focus:bg-ws-surface focus:px-3 focus:py-2 focus:text-sm focus:font-medium focus:text-ws-text focus:shadow-ws-overlay"
      >
        Skip to content
      </a>

      <aside className="sticky top-0 hidden h-svh border-r border-ws-border bg-ws-sidebar md:block">{nav}</aside>

      {/* phones and small tablets: one sticky 56px bar; the sidebar opens as a drawer */}
      <div className="sticky top-0 z-30 flex h-14 items-center gap-1 border-b border-ws-border bg-ws-surface/95 px-1.5 backdrop-blur-sm md:hidden">
        <MobileNav>{nav}</MobileNav>
        <Link href={dashboardPath()} className="flex min-h-11 min-w-0 flex-1 items-center gap-2 px-1">
          <Image
            src="/rcc-logo-transparent.png"
            alt=""
            width={20}
            height={20}
            className="rounded-[5px] border border-ws-border bg-white"
          />
          <span className="truncate text-sm font-semibold text-ws-text">
            RCC Workspace{' '}
            <Suspense>
              <CurrentViewLabel />
            </Suspense>
          </span>
        </Link>
        <AccountMenu compact email={email} name={name} image={image} role={role} />
      </div>

      <main id="workspace-content" tabIndex={-1} className="min-w-0 outline-none">
        <div className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-6 md:px-10 md:py-10">{children}</div>
      </main>
    </div>
  );
}
