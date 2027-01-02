'use client';

import { toast } from '@/components/ui/sonner';
import { officerAuthClient } from '@/app/(workspace)/officers/AuthClient';
import type { FormResult } from '@/lib/officers/form-actions';

const UNEXPECTED = 'Could not complete the request. Try again.';

/** Signs out and opens the sign-in page, for changes that need a recent sign-in. */
export async function signInAgain() {
  try {
    const { error } = await officerAuthClient.signOut();
    if (!error) {
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- a full load drops cached workspace data after an auth change
      window.location.assign('/dashboard/sign-in');
      return;
    }
  } catch {}
  toast.error('Couldn’t sign you out. Check your connection and try again.');
}

/** A toast that stays until dismissed and offers to sign in again (the session is too old for the change). */
export function reauthToast(message: string, id?: string | number) {
  toast.error(message, {
    id,
    duration: Infinity,
    action: { label: 'Sign in again', onClick: () => void signInAgain() },
  });
}

/**
 * Promise toast for a server action: a loading toast that turns into the action's success or error message when it
 * settles. A result that needs a fresh sign-in stays on screen with a “Sign in again” action. Resolves with the
 * action's result either way, so callers can still react to it.
 */
export function promiseToast<T extends FormResult>(
  action: Promise<T>,
  {
    loading,
    undo,
  }: {
    loading: string;
    /** offered as an Undo button on success */
    undo?: () => void;
  }
): Promise<T> {
  const outcome = action.then((result) => {
    if (!result.success) throw result;
    return result;
  });
  toast.promise(outcome, {
    loading,
    success: (result) => ({
      message: result.message,
      action: undo ? { label: 'Undo', onClick: undo } : undefined,
    }),
    error: (failure: unknown) => {
      const result = failure as Partial<FormResult> | undefined;
      const message = typeof result?.message === 'string' && result.message ? result.message : UNEXPECTED;
      return result?.reauth
        ? { message, duration: Infinity, action: { label: 'Sign in again', onClick: () => void signInAgain() } }
        : { message };
    },
  });
  // never rejects: a failed request already showed its error toast
  return action.catch(() => ({ message: UNEXPECTED }) as T);
}
