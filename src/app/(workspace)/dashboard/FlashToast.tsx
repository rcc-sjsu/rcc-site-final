'use client';

import { useEffect } from 'react';
import { toast } from '@/components/ui/sonner';

/**
 * One-time toast driven by a query flag (?updated=…, ?connected=…), e.g. after a redirect from a server action or
 * an OAuth callback. Shows once, then drops the flag from the URL so a refresh doesn't bring it back.
 */
export default function FlashToast({
  tone,
  message,
  clearParams,
}: {
  tone: 'success' | 'error';
  message: string;
  clearParams: string[];
}) {
  useEffect(() => {
    // a fixed id keeps a re-run effect (Strict Mode, re-render) from stacking the same toast
    const show = tone === 'success' ? toast.success : toast.error;
    show(message, { id: `flash:${clearParams.join(',')}` });
    const url = new URL(window.location.href);
    clearParams.forEach((param) => url.searchParams.delete(param));
    window.history.replaceState(window.history.state, '', url.pathname + url.search);
  }, [tone, message, clearParams]);

  return null;
}
