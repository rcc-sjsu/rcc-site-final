'use client';

import { useState } from 'react';
import { Loader2, LogOut } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/sonner';
import { officerAuthClient } from '../officers/AuthClient';

export default function SignOutButton() {
  const [pending, setPending] = useState(false);

  async function signOut() {
    setPending(true);
    try {
      const { error } = await officerAuthClient.signOut();
      if (!error) {
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- a full load drops cached workspace data after an auth change
        window.location.assign('/dashboard/sign-in');
        return;
      }
    } catch {}
    setPending(false);
    toast.error('Couldn’t sign out. Try again.');
  }

  return (
    <Button variant="ws-secondary" size="ws-sm" disabled={pending} onClick={signOut}>
      {pending ? <Loader2 aria-hidden className="motion-safe:animate-spin" /> : <LogOut aria-hidden />}
      {pending ? 'Signing out…' : 'Sign out'}
    </Button>
  );
}
