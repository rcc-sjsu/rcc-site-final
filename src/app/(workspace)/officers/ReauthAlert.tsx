'use client';

import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { InlineAlert } from '@/components/workspace/InlineAlert';
import { officerAuthClient } from './AuthClient';

/**
 * Shown when a sensitive change needs a fresh session (`FormResult.reauth`). Shows the server's message as-is,
 * with one action that signs out and goes to the sign-in page.
 */
export default function ReauthAlert({ message }: { message: string }) {
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);

  async function signInAgain() {
    setPending(true);
    setFailed(false);
    let ok = false;
    try {
      const { error } = await officerAuthClient.signOut();
      ok = !error;
    } catch {
      ok = false;
    }
    if (!ok) {
      // stay here: going to sign-in with the old session still active would just loop back
      setFailed(true);
      setPending(false);
      return;
    }
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- a full load drops cached workspace data after an auth change
    window.location.assign('/dashboard/sign-in');
  }

  return (
    <InlineAlert
      tone={failed ? 'error' : 'warning'}
      title={failed ? 'Couldn’t sign you out' : 'Sign in again to continue'}
      action={
        <Button type="button" variant="ws-secondary" size="ws-sm" disabled={pending} onClick={signInAgain}>
          {pending && <Loader2 aria-hidden className="motion-safe:animate-spin" />}
          {pending ? 'Signing out…' : failed ? 'Try again' : 'Sign in again'}
        </Button>
      }
    >
      {failed ? 'Check your connection and try again. ' : ''}
      {message}
    </InlineAlert>
  );
}
