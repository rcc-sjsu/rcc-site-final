'use client';

import { startTransition, useActionState, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Eye, EyeOff, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { FormField, wsInputClass } from '@/components/workspace/FormField';
import { InlineAlert } from '@/components/workspace/InlineAlert';
import type { OfficerRole } from '@/lib/officers/email';
import { cn } from '@/lib/utils';
import { setOfficerPassword, updateEditor, type FormResult } from './actions';
import ReauthAlert from './ReauthAlert';
import RoleDropdown from './RoleDropdown';

/**
 * Submit through the action without React's automatic form reset, so a rejected email or password stays in
 * the field for correction.
 */
function submitKeepingValues(event: FormEvent<HTMLFormElement>, action: (data: FormData) => void) {
  event.preventDefault();
  const data = new FormData(event.currentTarget);
  startTransition(() => action(data));
}

/** Shared wording for a confirm-password mismatch (also used by the reset dialog and sign-in reset). */
export const CONFIRM_MISMATCH = 'This doesn’t match the new password.';

/** After a failed submit, put the keyboard on the first field that needs attention. */
function useFocusFirstInvalid(formRef: React.RefObject<HTMLFormElement | null>, state: FormResult) {
  useEffect(() => {
    if (!state.fieldErrors || !Object.values(state.fieldErrors).some(Boolean)) return;
    formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [formRef, state]);
}

/** Invite form at the top of the Members view. */
export type MemberFeedback = {
  tone: 'success' | 'error';
  text: string;
  undo?: () => void;
  /** the session is too old for access changes: offer to sign in again */
  reauth?: boolean;
} | null;

export function EditorForm({
  onFeedback,
}: {
  /** when given, success and form-level errors go to the parent's shared banner instead of an alert here */
  onFeedback?: (feedback: MemberFeedback) => void;
} = {}) {
  const roleId = useId();
  const emailId = useId();
  const roleErrorId = `${roleId}-error`;
  const formRef = useRef<HTMLFormElement>(null);
  const [role, setRole] = useState<OfficerRole>('editor');
  /** an Admin invite waits here until it's confirmed */
  const [pendingAdmin, setPendingAdmin] = useState<FormData | null>(null);
  const [state, action, pending] = useActionState(
    async (previous: FormResult, data: FormData) => {
      const result = await updateEditor(previous, data);
      setPendingAdmin(null);
      if (result.success) {
        formRef.current?.reset();
        setRole('editor'); // the next invite starts from the least-privileged useful role again
      }
      const fieldLevel = Boolean(result.fieldErrors?.email || result.fieldErrors?.role);
      if (onFeedback && result.message && !fieldLevel) {
        onFeedback({ tone: result.success ? 'success' : 'error', text: result.message, reauth: result.reauth });
      }
      return result;
    },
    { message: '' }
  );
  useFocusFirstInvalid(formRef, state);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onFeedback?.(null); // a new attempt replaces whatever the last one said
    const data = new FormData(event.currentTarget);
    if (data.get('role') === 'admin') {
      setPendingAdmin(data);
      return;
    }
    startTransition(() => action(data));
  }

  const adminEmail = String(pendingAdmin?.get('email') ?? '').trim();

  return (
    <form ref={formRef} onSubmit={submit} aria-busy={pending} className="mt-3 grid gap-3">
      <input type="hidden" name="operation" value="invite" />
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_10rem_auto] sm:items-start">
        <FormField
          id={emailId}
          label="Email address"
          error={state.fieldErrors?.email}
          hint="Any email address. They sign in with Google or email using this address."
        >
          {(props) => (
            <Input
              {...props}
              type="email"
              name="email"
              autoComplete="off"
              placeholder="officer@example.com"
              maxLength={254}
              className={wsInputClass}
              required
            />
          )}
        </FormField>
        <div className="grid min-w-0 content-start gap-1.5">
          <label htmlFor={roleId} className="text-[13px] leading-5 font-medium text-ws-text">
            Role
          </label>
          <input type="hidden" name="role" value={role} />
          <RoleDropdown
            id={roleId}
            value={role}
            onValueChange={setRole}
            disabled={pending}
            invalid={Boolean(state.fieldErrors?.role)}
            describedBy={state.fieldErrors?.role ? roleErrorId : undefined}
          />
        </div>
        <Button type="submit" variant="ws-primary" size="ws" disabled={pending} className="sm:mt-[26px]">
          {pending && <Loader2 aria-hidden className="motion-safe:animate-spin" />}
          {pending ? 'Inviting…' : 'Invite'}
        </Button>
      </div>
      {state.fieldErrors?.role && (
        <InlineAlert id={roleErrorId} tone="error" size="sm">
          {state.fieldErrors.role}
        </InlineAlert>
      )}
      {!onFeedback &&
        state.message &&
        !state.fieldErrors?.email &&
        !state.fieldErrors?.role &&
        (state.reauth ? (
          <ReauthAlert message={state.message} />
        ) : (
          <InlineAlert tone={state.success ? 'success' : 'error'} size="sm">
            {state.message}
          </InlineAlert>
        ))}
      <Dialog
        open={pendingAdmin !== null}
        onOpenChange={(open) => {
          if (!open && !pending) setPendingAdmin(null);
        }}
      >
        <DialogContent
          data-workspace=""
          showCloseButton={!pending}
          className="rounded-[var(--ws-radius-lg)] shadow-ws-overlay ring-ws-border sm:max-w-md"
        >
          <DialogHeader className="pr-8">
            <DialogTitle className="text-base text-ws-text">Invite as an Admin?</DialogTitle>
            <DialogDescription className="text-[13px] leading-5 text-ws-muted">
              <span className="font-medium [overflow-wrap:anywhere] text-ws-text">{adminEmail || 'This person'}</span>{' '}
              will be able to publish and delete listings, invite and remove members, and change anyone’s role.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="border-ws-border bg-ws-subtle">
            <DialogClose render={<Button type="button" variant="ws-secondary" size="ws" disabled={pending} />}>
              Cancel
            </DialogClose>
            <Button
              type="button"
              variant="ws-primary"
              size="ws"
              disabled={pending}
              onClick={() => {
                if (pendingAdmin) startTransition(() => action(pendingAdmin));
              }}
            >
              {pending && <Loader2 aria-hidden className="motion-safe:animate-spin" />}
              {pending ? 'Inviting…' : 'Invite as Admin'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </form>
  );
}

/** Confirmation for removing a member. Controlled so it can be opened from a row's actions menu. */
export function RevokeAccessDialog({
  email,
  role,
  open,
  onOpenChange,
  onRevoked,
  finalFocus,
}: {
  email: string;
  /** the role the admin saw: removal fails if it changed in the meantime */
  role: OfficerRole;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onRevoked: (message: string) => void;
  finalFocus?: React.RefObject<HTMLElement | null>;
}) {
  const [state, action, pending] = useActionState(
    async (previous: FormResult, data: FormData) => {
      const result = await updateEditor(previous, data);
      if (result.success) {
        onOpenChange(false);
        onRevoked(result.message);
      }
      return result;
    },
    { message: '' }
  );

  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (!pending) onOpenChange(value);
      }}
    >
      <DialogContent
        data-workspace=""
        showCloseButton={!pending}
        finalFocus={finalFocus}
        className="rounded-[var(--ws-radius-lg)] shadow-ws-overlay ring-ws-border sm:max-w-md"
      >
        <DialogHeader className="pr-8">
          <DialogTitle className="text-base text-ws-text">Remove workspace access?</DialogTitle>
          <DialogDescription className="text-[13px] leading-5 text-ws-muted">
            <span className="font-medium break-all text-ws-text">{email}</span> will be signed out of the officer
            workspace and can’t sign back in unless invited again.
          </DialogDescription>
        </DialogHeader>
        <form action={action} aria-busy={pending} className="grid gap-4">
          <input type="hidden" name="operation" value="revoke" />
          <input type="hidden" name="email" value={email} />
          <input type="hidden" name="expectedRole" value={role} />
          {state.reauth ? (
            <ReauthAlert message={state.message} />
          ) : (
            state.message && !state.success && <InlineAlert tone="error">{state.message}</InlineAlert>
          )}
          <DialogFooter className="border-ws-border bg-ws-subtle">
            <DialogClose render={<Button type="button" variant="ws-secondary" size="ws" disabled={pending} />}>
              Cancel
            </DialogClose>
            <Button type="submit" variant="ws-danger" size="ws" disabled={pending}>
              {pending && <Loader2 aria-hidden className="motion-safe:animate-spin" />}
              {pending ? 'Removing…' : 'Remove access'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function PasswordForm() {
  const passwordId = useId();
  const confirmId = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [confirmError, setConfirmError] = useState('');
  const focusConfirmRef = useRef(false);
  const [state, action, pending] = useActionState(setOfficerPassword, { message: '' });
  useFocusFirstInvalid(formRef, state);
  // focus the confirmation only once its error has rendered, so it's announced with the field
  useEffect(() => {
    if (!focusConfirmRef.current) return;
    focusConfirmRef.current = false;
    document.getElementById(confirmId)?.focus();
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    const data = new FormData(event.currentTarget);
    if (String(data.get('password') ?? '') !== String(data.get('confirmPassword') ?? '')) {
      event.preventDefault();
      setConfirmError(CONFIRM_MISMATCH);
      focusConfirmRef.current = true;
      return;
    }
    setConfirmError('');
    submitKeepingValues(event, action);
  }

  return (
    <form ref={formRef} onSubmit={submit} aria-busy={pending} className="grid gap-4">
      <FormField
        id={passwordId}
        label="New password"
        error={state.fieldErrors?.password}
        hint="Use 12 to 128 characters. A short phrase is easier to remember."
      >
        {(props) => (
          <PasswordInput
            {...props}
            name="password"
            autoComplete="new-password"
            minLength={12}
            maxLength={128}
            required
            visible={showPassword}
            onToggle={() => setShowPassword((value) => !value)}
            onChange={() => confirmError && setConfirmError('')}
          />
        )}
      </FormField>
      <FormField id={confirmId} label="Confirm new password" error={confirmError}>
        {(props) => (
          <PasswordInput
            {...props}
            name="confirmPassword"
            autoComplete="new-password"
            maxLength={128}
            required
            visible={showConfirm}
            toggleLabel="password confirmation"
            onToggle={() => setShowConfirm((value) => !value)}
            onChange={() => confirmError && setConfirmError('')}
          />
        )}
      </FormField>
      {state.reauth ? (
        <ReauthAlert message={state.message} />
      ) : (
        state.message &&
        !state.success &&
        !state.fieldErrors?.password && <InlineAlert tone="error">{state.message}</InlineAlert>
      )}
      <Button type="submit" variant="ws-primary" size="ws" disabled={pending} className="w-full">
        {pending && <Loader2 aria-hidden className="motion-safe:animate-spin" />}
        {pending ? 'Saving password…' : 'Save password'}
      </Button>
    </form>
  );
}

/** Password input with a show/hide toggle (the toggle keeps its own accessible name in sync). */
export function PasswordInput({
  visible,
  onToggle,
  toggleLabel = 'password',
  className,
  ...props
}: React.ComponentProps<'input'> & { visible: boolean; onToggle: () => void; toggleLabel?: string }) {
  return (
    <span className="relative block">
      <Input
        {...props}
        type={visible ? 'text' : 'password'}
        className={cn(wsInputClass, 'pr-12 sm:pr-10', className)}
      />
      <Button
        type="button"
        variant="ws-ghost"
        size="ws-icon-sm"
        className="absolute top-1/2 right-0 -translate-y-1/2 sm:right-1"
        aria-label={visible ? `Hide ${toggleLabel}` : `Show ${toggleLabel}`}
        aria-pressed={visible}
        onClick={onToggle}
      >
        {visible ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
      </Button>
    </span>
  );
}
