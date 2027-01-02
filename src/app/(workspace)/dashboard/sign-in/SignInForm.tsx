'use client';

import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { ArrowLeft, Loader2 } from 'lucide-react';
import { FcGoogle } from 'react-icons/fc';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { FormField, wsInputClass } from '@/components/workspace/FormField';
import { InlineAlert } from '@/components/workspace/InlineAlert';
import { officerAuthClient } from '../../officers/AuthClient';
import { CONFIRM_MISMATCH, PasswordInput } from '../../officers/OfficerForms';

type Mode = 'signin' | 'setup' | 'forgot' | 'reset';
type Feedback = { tone: 'error' | 'info'; text: string } | null;

const labels = {
  signin: 'Sign in',
  setup: 'Send setup link',
  forgot: 'Send reset link',
  reset: 'Save new password',
};

const pendingLabels = {
  signin: 'Signing in…',
  setup: 'Sending link…',
  forgot: 'Sending link…',
  reset: 'Saving password…',
};

export default function SignInForm({
  googleEnabled,
  emailDelivery,
  error,
  linkReplaced = false,
  reset,
  resetDone,
}: {
  googleEnabled: boolean;
  emailDelivery: boolean;
  error: boolean;
  /** an old-style setup link (token in the query) was opened; those no longer sign in */
  linkReplaced?: boolean;
  reset: boolean;
  resetDone: boolean;
}) {
  const [mode, setMode] = useState<Mode>(reset ? 'reset' : 'signin');
  const [email, setEmail] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [pending, setPending] = useState(false);
  const [googlePending, setGooglePending] = useState(false);
  /** the last email + password attempt was rejected: mark both fields and point them at the message */
  const [credentialError, setCredentialError] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [confirmError, setConfirmError] = useState('');
  const [passwordError, setPasswordError] = useState('');
  /** focus moves only after the error it points at has rendered, so the error is announced with the field */
  const focusAfterRender = useRef<'password' | 'confirm' | 'request-link' | null>(null);
  const requestLinkRef = useRef<HTMLButtonElement>(null);
  const [missingResetToken, setMissingResetToken] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>(
    linkReplaced
      ? {
          tone: 'error',
          text: 'That setup link is no longer valid. Choose “First time? Set up your account” to get a new one.',
        }
      : error
        ? {
            tone: 'error',
            text: 'That sign-in link or Google account could not be used. Use the Google account for your invited email. If that address isn’t Gmail or Google Workspace, or you already opened your invitation, choose “First time? Set up your account”: the emailed link lets you continue with Google.',
          }
        : resetDone
          ? {
              tone: 'info',
              text: 'Your password has been updated. Sign in with your new password.',
            }
          : null
  );

  const resetToken = useRef<string | undefined>(undefined);

  useEffect(() => {
    if (!reset) return;
    const token = window.location.hash ? new URLSearchParams(window.location.hash.slice(1)).get('token') : null;
    if (token) {
      resetToken.current = token;
      window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
    } else if (!resetToken.current) {
      setMissingResetToken(true);
    }
  }, [reset]);

  const passwordId = useId();
  const confirmId = useId();
  const emailId = useId();
  const feedbackId = useId();
  const focusTarget = useRef<HTMLInputElement>(null);

  function changeMode(nextMode: Mode) {
    if (nextMode !== 'reset') {
      resetToken.current = undefined;
      setMissingResetToken(false);
    }
    setFeedback(null);
    setCredentialError(false);
    setConfirmError('');
    setPasswordError('');
    setShowPassword(false);
    setShowConfirm(false);
    setMode(nextMode);
    requestAnimationFrame(() => focusTarget.current?.focus());
  }

  async function signInWithGoogle() {
    setPending(true);
    setGooglePending(true);
    setFeedback(null);
    setCredentialError(false);
    try {
      const { error } = await officerAuthClient.signIn.social({
        provider: 'google',
        callbackURL: '/dashboard',
        errorCallbackURL: '/dashboard/sign-in?error=1',
      });
      if (error) setFeedback({ tone: 'error', text: error.message ?? 'Google sign-in failed.' });
    } catch {
      setFeedback({ tone: 'error', text: 'Could not connect to Google. Try again.' });
    } finally {
      setPending(false);
      setGooglePending(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const submittedEmail = email.trim().toLowerCase();
    const password = String(form.get('password') ?? '');
    if (mode === 'reset' && password !== String(form.get('confirmPassword') ?? '')) {
      setConfirmError(CONFIRM_MISMATCH);
      focusAfterRender.current = 'confirm';
      return;
    }
    setConfirmError('');
    setPasswordError('');
    setFeedback(null);
    setCredentialError(false);
    setPending(true);

    try {
      switch (mode) {
        case 'signin': {
          const { error } = await officerAuthClient.signIn.email({ email: submittedEmail, password });
          if (error) {
            setFeedback({ tone: 'error', text: error.message ?? 'Sign-in failed.' });
            setCredentialError(true);
          } else {
            // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- a full load drops cached workspace data after an auth change
            window.location.assign('/dashboard');
          }
          break;
        }
        case 'setup': {
          const { error } = await officerAuthClient.signIn.magicLink({
            email: submittedEmail,
            callbackURL: '/dashboard/set-password',
            errorCallbackURL: '/dashboard/sign-in?error=1',
          });
          setFeedback(
            error
              ? { tone: 'error', text: error.message ?? 'Could not send a setup link.' }
              : { tone: 'info', text: 'Check your inbox for a setup link if this address has been invited.' }
          );
          break;
        }
        case 'forgot': {
          const { error } = await officerAuthClient.requestPasswordReset({
            email: submittedEmail,
            redirectTo: '/dashboard/sign-in?reset=1',
          });
          setFeedback(
            error
              ? { tone: 'error', text: error.message ?? 'Could not send a reset link.' }
              : { tone: 'info', text: 'Check your inbox for a password reset link.' }
          );
          break;
        }
        case 'reset': {
          if (!resetToken.current) {
            setMissingResetToken(true);
            setFeedback({ tone: 'error', text: 'This password reset link is invalid. Request a new link.' });
            break;
          }
          const { error } = await officerAuthClient.resetPassword({ token: resetToken.current, newPassword: password });
          if (error) {
            const code = 'code' in error && typeof error.code === 'string' ? error.code : '';
            if (code === 'INVALID_TOKEN' || /token|expired/i.test(error.message ?? '')) {
              // used or expired link: offer a new one instead of a dead-end error
              resetToken.current = undefined;
              setMissingResetToken(true);
              focusAfterRender.current = 'request-link';
            } else if (code.startsWith('PASSWORD_') || /password/i.test(error.message ?? '')) {
              setPasswordError(error.message ?? 'Choose a different password.');
              focusAfterRender.current = 'password';
            } else {
              setFeedback({ tone: 'error', text: error.message ?? 'Could not reset the password.' });
            }
          } else {
            resetToken.current = undefined;
            // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- a full load drops cached workspace data after an auth change
            window.location.assign('/dashboard/sign-in?reset=done');
          }
          break;
        }
      }
    } catch {
      setFeedback({ tone: 'error', text: 'Could not complete the request. Try again.' });
    } finally {
      setPending(false);
    }
  }

  const emailRequest = mode === 'setup' || mode === 'forgot';
  const headings: Record<Mode, { title: string; description?: string }> = {
    signin: { title: 'Officer sign-in', description: 'Use the email address your RCC admin invited.' },
    setup: {
      title: 'Set up email sign-in',
      description: 'We’ll email a link to set up a password or Google for your invited address.',
    },
    forgot: { title: 'Reset your password', description: 'We’ll email you a link to choose a new password.' },
    reset: { title: 'Choose a new password' },
  };

  // runs after every commit: a pending focus request is served once its error (or link) is on screen
  useEffect(() => {
    const target = focusAfterRender.current;
    if (!target) return;
    focusAfterRender.current = null;
    if (target === 'request-link') requestLinkRef.current?.focus();
    else document.getElementById(target === 'confirm' ? confirmId : passwordId)?.focus();
  });

  /** while a credential error is showing, both fields are invalid and described by the message */
  function credentialProps(describedBy: string | undefined) {
    if (!credentialError || mode !== 'signin') return {};
    return {
      'aria-invalid': true as const,
      'aria-describedby': [describedBy, feedbackId].filter(Boolean).join(' '),
    };
  }

  return (
    <>
      {/* the page's h1 follows the active mode (AuthShell renders only the logo above it) */}
      <div className="-mt-3 mb-6 grid gap-1 text-center">
        <h1 className="text-xl leading-7 font-semibold tracking-tight text-ws-text">{headings[mode].title}</h1>
        {headings[mode].description && (mode === 'signin' || emailDelivery) && (
          <p className="text-[13px] leading-5 text-ws-muted">{headings[mode].description}</p>
        )}
      </div>

      {mode === 'signin'
        ? googleEnabled && (
            <>
              <Button
                type="button"
                variant="ws-secondary"
                size="ws"
                className="w-full gap-2"
                aria-label={googlePending ? 'Connecting to Google…' : 'Continue with Google'}
                disabled={pending}
                onClick={signInWithGoogle}
              >
                {googlePending ? (
                  <Loader2 aria-hidden className="motion-safe:animate-spin" />
                ) : (
                  <FcGoogle aria-hidden focusable="false" className="size-4" />
                )}
                <span>{googlePending ? 'Connecting…' : 'Continue with Google'}</span>
              </Button>
              <div className="my-4 flex items-center gap-3 text-xs text-ws-muted">
                <span aria-hidden className="h-px flex-1 bg-ws-border" />
                <span>or sign in with email</span>
                <span aria-hidden className="h-px flex-1 bg-ws-border" />
              </div>
            </>
          )
        : emailRequest &&
          !emailDelivery && (
            <InlineAlert tone="warning" size="sm" live={false} className="mb-4">
              Password emails are currently unavailable.{googleEnabled && ' You can sign in with Google instead.'}
            </InlineAlert>
          )}

      {mode === 'reset' && missingResetToken && (
        <InlineAlert
          tone="error"
          title="This reset link is missing or expired"
          action={
            <Button
              ref={requestLinkRef}
              type="button"
              variant="ws-secondary"
              size="ws-sm"
              onClick={() => changeMode('forgot')}
            >
              Request a new link
            </Button>
          }
        >
          Request a new link to choose a password.
        </InlineAlert>
      )}

      {!(mode === 'reset' && missingResetToken) && (
        <form onSubmit={submit} aria-busy={pending} className="grid gap-4">
          {mode !== 'reset' && (
            <FormField id={emailId} label="Email address">
              {(props) => (
                <Input
                  {...props}
                  ref={focusTarget}
                  name="email"
                  type="email"
                  autoComplete="email"
                  placeholder="you@example.com"
                  value={email}
                  onChange={(event) => {
                    setEmail(event.target.value);
                    setCredentialError(false);
                  }}
                  {...credentialProps(props['aria-describedby'])}
                  className={wsInputClass}
                  required
                />
              )}
            </FormField>
          )}
          {(mode === 'signin' || mode === 'reset') && (
            <FormField
              id={passwordId}
              label={mode === 'reset' ? 'New password' : 'Password'}
              hint={mode === 'reset' ? 'Use 12 to 128 characters.' : undefined}
              error={mode === 'reset' ? passwordError : undefined}
            >
              {(props) => (
                <PasswordInput
                  {...props}
                  ref={mode === 'reset' ? focusTarget : undefined}
                  name="password"
                  maxLength={128}
                  minLength={mode === 'reset' ? 12 : undefined}
                  autoComplete={mode === 'reset' ? 'new-password' : 'current-password'}
                  required
                  visible={showPassword}
                  onToggle={() => setShowPassword(!showPassword)}
                  onChange={() => {
                    setCredentialError(false);
                    setPasswordError('');
                    setConfirmError('');
                  }}
                  {...credentialProps(props['aria-describedby'])}
                />
              )}
            </FormField>
          )}
          {mode === 'reset' && (
            <FormField id={confirmId} label="Confirm new password" error={confirmError}>
              {(props) => (
                <PasswordInput
                  {...props}
                  name="confirmPassword"
                  maxLength={128}
                  autoComplete="new-password"
                  required
                  visible={showConfirm}
                  toggleLabel="password confirmation"
                  onToggle={() => setShowConfirm(!showConfirm)}
                  onChange={() => confirmError && setConfirmError('')}
                />
              )}
            </FormField>
          )}
          <Button
            type="submit"
            variant="ws-primary"
            size="ws"
            className="w-full"
            disabled={pending || (emailRequest && !emailDelivery)}
          >
            {pending && !googlePending && <Loader2 aria-hidden className="motion-safe:animate-spin" />}
            {pending && !googlePending ? pendingLabels[mode] : labels[mode]}
          </Button>
        </form>
      )}

      <div aria-live="polite">
        {feedback && (
          <InlineAlert
            id={feedbackId}
            tone={feedback.tone === 'error' ? 'error' : 'success'}
            live={feedback.tone === 'error'}
            className="mt-4"
          >
            {feedback.text}
          </InlineAlert>
        )}
      </div>

      <div className="mt-5 flex flex-col items-start gap-1 border-t border-ws-border pt-3">
        {mode === 'signin' ? (
          <div className="flex w-full flex-wrap items-center justify-between gap-x-2">
            <Button
              type="button"
              variant="ws-ghost"
              size="ws-sm"
              className="-ml-2.5 text-ws-accent hover:text-ws-accent"
              disabled={pending}
              onClick={() => changeMode('forgot')}
            >
              Forgot password?
            </Button>
            <Button
              type="button"
              variant="ws-ghost"
              size="ws-sm"
              className="-ml-2.5 text-ws-accent hover:text-ws-accent sm:-mr-2.5 sm:ml-0"
              disabled={pending}
              onClick={() => changeMode('setup')}
            >
              First time? Set up your account
            </Button>
          </div>
        ) : (
          <Button
            type="button"
            variant="ws-ghost"
            size="ws-sm"
            className="-ml-2.5"
            disabled={pending}
            onClick={() => changeMode('signin')}
          >
            <ArrowLeft aria-hidden /> Back to sign-in
          </Button>
        )}
      </div>
    </>
  );
}
