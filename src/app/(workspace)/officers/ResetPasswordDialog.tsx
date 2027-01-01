'use client';

import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Loader2, Mail } from 'lucide-react';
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
import { FormField } from '@/components/workspace/FormField';
import { InlineAlert } from '@/components/workspace/InlineAlert';
import { officerAuthClient } from './AuthClient';
import { CONFIRM_MISMATCH, PasswordInput } from './OfficerForms';

export default function ResetPasswordDialog({ email, emailDelivery }: { email: string; emailDelivery: boolean }) {
  const currentId = useId();
  const nextId = useId();
  const confirmId = useId();
  const [open, setOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNext, setShowNext] = useState(false);
  const [pending, setPending] = useState(false);
  const [sendingLink, setSendingLink] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: 'error' | 'info'; text: string } | null>(null);
  const [fieldError, setFieldError] = useState<{
    field: 'currentPassword' | 'newPassword' | 'confirmPassword';
    text: string;
  } | null>(null);
  /** focus moves to the invalid field only after its error has rendered */
  const focusAfterRender = useRef<string | null>(null);
  useEffect(() => {
    const id = focusAfterRender.current;
    if (!id) return;
    focusAfterRender.current = null;
    document.getElementById(id)?.focus();
  });

  function resetState() {
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setShowCurrent(false);
    setShowNext(false);
    setFeedback(null);
    setFieldError(null);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFeedback(null);
    setFieldError(null);

    if (newPassword.length < 12 || newPassword.length > 128) {
      setFieldError({ field: 'newPassword', text: 'Use 12 to 128 characters for your new password.' });
      focusAfterRender.current = nextId;
      return;
    }
    if (newPassword !== confirmPassword) {
      setFieldError({ field: 'confirmPassword', text: CONFIRM_MISMATCH });
      focusAfterRender.current = confirmId;
      return;
    }

    setPending(true);
    try {
      const { error } = await officerAuthClient.changePassword({
        currentPassword,
        newPassword,
        revokeOtherSessions: true,
      });
      if (error) {
        const code = 'code' in error && typeof error.code === 'string' ? error.code : '';
        if (code === 'INVALID_PASSWORD' || /current password|invalid password/i.test(error.message ?? '')) {
          setFieldError({ field: 'currentPassword', text: 'That isn’t your current password.' });
          focusAfterRender.current = currentId;
        } else if (code.startsWith('PASSWORD_')) {
          setFieldError({ field: 'newPassword', text: error.message ?? 'Choose a different password.' });
          focusAfterRender.current = nextId;
        } else {
          setFeedback({ tone: 'error', text: error.message ?? 'Could not update your password.' });
        }
        return;
      }
      resetState();
      setOpen(false);
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- a full load drops cached workspace data after an auth change
      window.location.assign('/dashboard?view=account&updated=password');
    } catch {
      setFeedback({ tone: 'error', text: 'Could not update your password. Try again.' });
    } finally {
      setPending(false);
    }
  }

  async function handleSendResetLink() {
    setFeedback(null);
    setSendingLink(true);
    try {
      const { error } = await officerAuthClient.requestPasswordReset({
        email,
        redirectTo: '/dashboard/sign-in?reset=1',
      });
      setFeedback(
        error
          ? { tone: 'error', text: error.message ?? 'Could not send a reset link.' }
          : { tone: 'info', text: 'Check your inbox for a password reset link.' }
      );
    } catch {
      setFeedback({ tone: 'error', text: 'Could not send a reset link. Try again.' });
    } finally {
      setSendingLink(false);
    }
  }

  const busy = pending || sendingLink;

  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (busy) return;
        if (!value) resetState();
        setOpen(value);
      }}
    >
      <DialogTrigger render={<Button type="button" variant="ws-secondary" size="ws-sm" />}>
        Change password
      </DialogTrigger>
      <DialogContent
        data-workspace=""
        showCloseButton={!busy}
        className="grid-rows-[auto_minmax(0,1fr)] gap-0 overflow-hidden rounded-[var(--ws-radius-lg)] p-0 shadow-ws-overlay ring-ws-border sm:max-w-md"
      >
        <DialogHeader className="gap-1 border-b border-ws-border px-5 py-4 pr-14">
          <DialogTitle className="text-base text-ws-text">Change password</DialogTitle>
          <DialogDescription className="text-[13px] leading-5 text-ws-muted">
            For <span className="font-medium break-all text-ws-text">{email}</span>. Other signed-in sessions will be
            signed out.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} aria-busy={pending} className="grid min-h-0 grid-rows-[minmax(0,1fr)_auto]">
          <div className="grid content-start gap-4 overflow-y-auto px-5 py-4">
            <FormField
              id={currentId}
              label="Current password"
              error={fieldError?.field === 'currentPassword' ? fieldError.text : undefined}
            >
              {(props) => (
                <PasswordInput
                  {...props}
                  name="currentPassword"
                  autoComplete="current-password"
                  value={currentPassword}
                  onChange={(event) => {
                    setCurrentPassword(event.target.value);
                    if (fieldError?.field === 'currentPassword') setFieldError(null);
                  }}
                  required
                  visible={showCurrent}
                  toggleLabel="current password"
                  onToggle={() => setShowCurrent((value) => !value)}
                />
              )}
            </FormField>

            <FormField
              id={nextId}
              label="New password"
              hint="Use 12 to 128 characters."
              error={fieldError?.field === 'newPassword' ? fieldError.text : undefined}
            >
              {(props) => (
                <PasswordInput
                  {...props}
                  name="newPassword"
                  autoComplete="new-password"
                  minLength={12}
                  maxLength={128}
                  value={newPassword}
                  onChange={(event) => {
                    setNewPassword(event.target.value);
                    if (fieldError?.field !== 'currentPassword') setFieldError(null);
                  }}
                  required
                  visible={showNext}
                  toggleLabel="new password"
                  onToggle={() => setShowNext((value) => !value)}
                />
              )}
            </FormField>

            <FormField
              id={confirmId}
              label="Confirm new password"
              error={fieldError?.field === 'confirmPassword' ? fieldError.text : undefined}
            >
              {(props) => (
                <PasswordInput
                  {...props}
                  name="confirmPassword"
                  autoComplete="new-password"
                  minLength={12}
                  maxLength={128}
                  value={confirmPassword}
                  onChange={(event) => {
                    setConfirmPassword(event.target.value);
                    if (fieldError?.field === 'confirmPassword') setFieldError(null);
                  }}
                  required
                  visible={showNext}
                  toggleLabel="password confirmation"
                  onToggle={() => setShowNext((value) => !value)}
                />
              )}
            </FormField>

            {feedback && (
              <InlineAlert tone={feedback.tone === 'error' ? 'error' : 'success'}>{feedback.text}</InlineAlert>
            )}

            <div className="grid gap-1 border-t border-ws-border pt-3">
              <p className="text-[13px] font-medium text-ws-text">Forgot your current password?</p>
              {emailDelivery ? (
                <Button
                  type="button"
                  variant="ws-ghost"
                  size="ws-sm"
                  disabled={busy}
                  onClick={handleSendResetLink}
                  className="-ml-2.5 h-auto min-h-11 w-fit justify-start text-left whitespace-normal text-ws-accent hover:text-ws-accent sm:min-h-7"
                >
                  {sendingLink ? <Loader2 aria-hidden className="motion-safe:animate-spin" /> : <Mail aria-hidden />}
                  {sendingLink ? 'Sending link…' : 'Email me a reset link instead'}
                </Button>
              ) : (
                <p className="text-xs leading-4 text-ws-muted">
                  Reset emails aren’t available right now, so you’ll need your current password.
                </p>
              )}
            </div>
          </div>

          <DialogFooter className="mx-0 mb-0 rounded-none border-ws-border bg-ws-subtle px-5 py-3">
            <DialogClose render={<Button type="button" variant="ws-secondary" size="ws" disabled={busy} />}>
              Cancel
            </DialogClose>
            <Button type="submit" variant="ws-primary" size="ws" disabled={busy}>
              {pending && <Loader2 aria-hidden className="motion-safe:animate-spin" />}
              {pending ? 'Updating…' : 'Update password'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
