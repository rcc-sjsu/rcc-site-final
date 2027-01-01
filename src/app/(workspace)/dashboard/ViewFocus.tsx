'use client';

import { useEffect } from 'react';

let hasMounted = false;

/**
 * After a client-side view change, move focus to the new view's heading so keyboard and screen-reader users land
 * on the content (not <body>). Skipped on the first load so the page doesn't steal focus.
 */
export default function ViewFocus({ view }: { view: string }) {
  useEffect(() => {
    if (!hasMounted) {
      hasMounted = true;
      return;
    }
    // keep focus where it is if the user already moved into the new content (e.g. a link inside it)
    const main = document.getElementById('workspace-content');
    if (main?.contains(document.activeElement) && document.activeElement !== main) return;
    main?.querySelector<HTMLElement>('h1')?.focus({ preventScroll: false });
  }, [view]);
  return null;
}
