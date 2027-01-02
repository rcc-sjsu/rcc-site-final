'use client';

import { usePathname, useSearchParams } from 'next/navigation';
import { resolveView, type WorkspaceView } from './navigation';

/** The sidebar view the current URL belongs to: listing pages (/dashboard/events/12) count as their list's view. */
export function useWorkspaceView(): WorkspaceView {
  const pathname = usePathname();
  const view = useSearchParams().get('view');
  if (pathname.startsWith('/dashboard/events/')) return 'events';
  if (pathname.startsWith('/dashboard/opportunities/')) return 'opportunities';
  return resolveView(view);
}
