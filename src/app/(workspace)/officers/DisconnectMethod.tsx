'use client';

import { useActionState, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { InlineAlert } from '@/components/workspace/InlineAlert';
import type { SignInMethod } from '@/lib/officers/methods';
import { disconnectOfficerMethod } from './actions';
import ReauthAlert from './ReauthAlert';

export default function DisconnectMethod({
  method,
  disabled,
  describedBy,
}: {
  method: SignInMethod;
  disabled: boolean;
  /** id of the text explaining why the action is unavailable */
  describedBy?: string;
}) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState(disconnectOfficerMethod, { message: '' });

  const isGoogle = method === 'google';
  const triggerLabel = isGoogle ? 'Disconnect' : 'Remove';

  if (disabled) {
    // stays focusable while unavailable so keyboard and screen-reader users can hear why
    return (
      <Button
        type="button"
        variant="ws-secondary"
        size="ws-sm"
        disabled
        focusableWhenDisabled
        aria-describedby={describedBy}
        className="cursor-not-allowed aria-disabled:opacity-60 aria-disabled:hover:bg-ws-surface"
      >
        {triggerLabel}
      </Button>
    );
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (!pending) setOpen(value);
      }}
    >
      <DialogTrigger
        render={<Button type="button" variant="ws-secondary" size="ws-sm" className="hover:text-ws-danger" />}
      >
        {triggerLabel}
      </DialogTrigger>
      <DialogContent
        data-workspace=""
        showCloseButton={!pending}
        className="rounded-[var(--ws-radius-lg)] shadow-ws-overlay ring-ws-border sm:max-w-md"
      >
        <DialogHeader className="pr-8">
          <DialogTitle className="text-base text-ws-text">
            {isGoogle ? 'Disconnect Google sign-in?' : 'Remove email and password sign-in?'}
          </DialogTitle>
          <DialogDescription className="text-[13px] leading-5 text-ws-muted">
            {isGoogle
              ? 'You’ll still be able to sign in with your email and password. You can reconnect Google any time.'
              : 'Your password will be deleted. You’ll still be able to sign in with Google, and can set a new password later.'}
          </DialogDescription>
        </DialogHeader>
        <form action={action} aria-busy={pending} className="grid gap-4">
          <input type="hidden" name="method" value={method} />
          {state.reauth ? (
            <ReauthAlert message={state.message} />
          ) : (
            state.message && <InlineAlert tone="error">{state.message}</InlineAlert>
          )}
          <DialogFooter className="border-ws-border bg-ws-subtle">
            <DialogClose render={<Button type="button" variant="ws-secondary" size="ws" disabled={pending} />}>
              Cancel
            </DialogClose>
            <Button type="submit" variant="ws-danger" size="ws" disabled={pending}>
              {pending && <Loader2 aria-hidden className="motion-safe:animate-spin" />}
              {pending
                ? isGoogle
                  ? 'Disconnecting…'
                  : 'Removing…'
                : isGoogle
                  ? 'Disconnect Google'
                  : 'Remove password'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
