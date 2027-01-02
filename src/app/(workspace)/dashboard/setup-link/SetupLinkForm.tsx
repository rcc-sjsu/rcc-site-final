'use client';

import { useEffect, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Button, LinkButton } from '@/components/ui/button';
import { InlineAlert } from '@/components/workspace/InlineAlert';
import { redeemSetupLink } from './actions';

/**
 * Reads the setup token from the URL fragment (never sent to the server) and
 * redeems it only when the officer clicks Continue.
 */
export default function SetupLinkForm() {
  const token = useRef<string | undefined>(undefined);
  const [status, setStatus] = useState<'checking' | 'ready' | 'missing'>('checking');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const value = window.location.hash ? new URLSearchParams(window.location.hash.slice(1)).get('token') : null;
    if (value) {
      token.current = value;
      // keep the token out of history and anything that reads the address bar later
      window.history.replaceState(window.history.state, '', window.location.pathname);
    }
    // the fragment is only readable after hydration, so this page can't know sooner
    setStatus(token.current ? 'ready' : 'missing');
  }, []);

  async function redeem() {
    setPending(true);
    setError('');
    try {
      const result = await redeemSetupLink(token.current);
      if (result.ok) {
        token.current = undefined;
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- a full load drops cached workspace data after an auth change
        window.location.assign('/dashboard/set-password');
        return;
      }
      token.current = undefined;
      setError(result.message);
      setStatus('missing');
    } catch {
      setError('Could not complete the request. Try again.');
    }
    setPending(false);
  }

  if (status === 'checking') return null;

  if (status === 'missing') {
    return (
      <InlineAlert
        tone="error"
        title="This setup link can’t be used"
        action={
          <LinkButton href="/dashboard/sign-in" variant="ws-secondary" size="ws-sm">
            Request a new link
          </LinkButton>
        }
      >
        {error || 'The link is missing its code, or it has expired. Request a new setup link from the sign-in page.'}
      </InlineAlert>
    );
  }

  return (
    <div className="grid gap-4">
      <p className="text-center text-[13px] leading-5 text-ws-muted">
        Continue to set up how you’ll sign in: a password or Google. The link works once, and you’ll need to finish
        setup before you can open the workspace.
      </p>
      <Button type="button" variant="ws-primary" size="ws" className="w-full" disabled={pending} onClick={redeem}>
        {pending && <Loader2 aria-hidden className="motion-safe:animate-spin" />}
        {pending ? 'Signing in…' : 'Continue'}
      </Button>
      {error && <InlineAlert tone="error">{error}</InlineAlert>}
    </div>
  );
}
