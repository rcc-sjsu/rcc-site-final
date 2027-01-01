'use client';

import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { FcGoogle } from 'react-icons/fc';
import { Button } from '@/components/ui/button';
import { InlineAlert } from '@/components/workspace/InlineAlert';
import { officerAuthClient } from './AuthClient';
import ReauthAlert from './ReauthAlert';

export default function ConnectGoogle() {
  const [message, setMessage] = useState('');
  /** linking needs a recent sign-in; the server answers SESSION_NOT_FRESH otherwise */
  const [reauth, setReauth] = useState(false);
  const [pending, setPending] = useState(false);

  async function connect() {
    setPending(true);
    setMessage('');
    setReauth(false);
    try {
      const { error } = await officerAuthClient.linkSocial({
        provider: 'google',
        callbackURL: '/dashboard?view=account&connected=google',
        errorCallbackURL: '/dashboard?view=account&accountError=1',
      });
      if (error) {
        setReauth('code' in error && error.code === 'SESSION_NOT_FRESH');
        setMessage(error.message ?? 'Could not connect Google.');
      }
    } catch {
      setMessage('Could not complete the request. Try again.');
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="grid justify-items-start gap-2 sm:justify-items-end">
      <Button size="ws-sm" variant="ws-secondary" disabled={pending} onClick={connect}>
        {pending ? <Loader2 aria-hidden className="motion-safe:animate-spin" /> : <FcGoogle aria-hidden />}
        <span>{pending ? 'Connecting…' : 'Connect Google'}</span>
      </Button>
      {message &&
        (reauth ? (
          <ReauthAlert message={message} />
        ) : (
          <InlineAlert tone="error" size="sm">
            {message}
          </InlineAlert>
        ))}
    </div>
  );
}
