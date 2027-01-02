'use client';

import { usePathname, useSearchParams } from 'next/navigation';
import { resolveView, type WorkspaceView } from './navigation';

/**
 * The sidebar view the current URL belongs to: listing pages (/dashboard/events/12) count as their list's view.
 * On the dashboard's own host the browser shows /events/12 (src/proxy.ts rewrites it), so the prefix is optional.
 */
export function useWorkspaceView(): WorkspaceView {
  const pathname = usePathname();
  const view = useSearchParams().get('view');
  if (/^(?:\/dashboard)?\/events\//.test(pathname)) return 'events';
  if (/^(?:\/dashboard)?\/opportunities\//.test(pathname)) return 'opportunities';
  return resolveView(view);
}
