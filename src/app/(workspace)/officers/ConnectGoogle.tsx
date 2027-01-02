'use client';

import { dashboardPath } from '@/lib/officers/dashboard-url';
import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { FcGoogle } from 'react-icons/fc';
import { Button } from '@/components/ui/button';
import { InlineAlert } from '@/components/workspace/InlineAlert';
import { officerAuthClient } from './AuthClient';
import ReauthAlert from './ReauthAlert';

export default function ConnectGoogle({
  callbackURL = dashboardPath('?view=account&connected=google'),
  errorCallbackURL = dashboardPath('?view=account&accountError=1'),
  label = 'Connect Google',
  block = false,
}: {
  callbackURL?: string;
  errorCallbackURL?: string;
  label?: string;
  /** full-width button (finish-setup page) instead of the compact Account row action */
  block?: boolean;
} = {}) {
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
        callbackURL,
        errorCallbackURL,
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
    <div className={block ? 'grid gap-2' : 'grid justify-items-start gap-2 sm:justify-items-end'}>
      <Button
        size={block ? 'ws' : 'ws-sm'}
        variant="ws-secondary"
        disabled={pending}
        onClick={connect}
        className={block ? 'w-full' : undefined}
      >
        {pending ? <Loader2 aria-hidden className="motion-safe:animate-spin" /> : <FcGoogle aria-hidden />}
        <span>{pending ? 'Connecting…' : label}</span>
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
