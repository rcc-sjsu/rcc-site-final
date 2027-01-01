'use client';

import { useState } from 'react';
import { Loader2, LogOut } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { officerAuthClient } from '../officers/AuthClient';

export default function SignOutButton() {
  const [status, setStatus] = useState<'idle' | 'pending' | 'error'>('idle');

  async function signOut() {
    setStatus('pending');
    try {
      const { error } = await officerAuthClient.signOut();
      if (error) setStatus('error');
      else {
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- a full load drops cached workspace data after an auth change
        window.location.assign('/dashboard/sign-in');
      }
    } catch {
      setStatus('error');
    }
  }

  return (
    <div className="grid justify-items-start gap-1.5 sm:justify-items-end">
      <Button variant="ws-secondary" size="ws-sm" disabled={status === 'pending'} onClick={signOut}>
        {status === 'pending' ? <Loader2 aria-hidden className="motion-safe:animate-spin" /> : <LogOut aria-hidden />}
        {status === 'pending' ? 'Signing out…' : 'Sign out'}
      </Button>
      {status === 'error' && (
        <p role="alert" className="text-xs text-ws-danger">
          Couldn’t sign out. Try again.
        </p>
      )}
    </div>
  );
}
