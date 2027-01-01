'use client';

import {
  startTransition,
  useActionState,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import { Eye, EyeOff, ImagePlus, Loader2, RefreshCw, Trash2, X } from 'lucide-react';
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
import { Textarea } from '@/components/ui/textarea';
import { FormField, wsInputClass, wsTextareaClass } from '@/components/workspace/FormField';
import { InlineAlert } from '@/components/workspace/InlineAlert';
import type { OfficerRole } from '@/lib/officers/email';
import type { DashboardListing } from '@/lib/officers/listings';
import { cn } from '@/lib/utils';
import { saveListing, setOfficerPassword, updateEditor, type FormResult } from './actions';
import ReauthAlert from './ReauthAlert';
import RoleDropdown from './RoleDropdown';
import { uploadErrorFor } from './useImageUpload';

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

export function ListingForm({
  kind,
  listing,
  onSaved,
  onPendingChange,
  onEdited,
  onCancel,
  onRequestDelete,
  uploadEnabled = false,
  locked = false,
}: {
  kind: DashboardListing['kind'];
  listing?: DashboardListing;
  onSaved: (message: string) => void;
  onPendingChange: (pending: boolean) => void;
  onEdited: () => void;
  onCancel?: () => void;
  onRequestDelete?: () => void;
  uploadEnabled?: boolean;
  /** a confirmation (delete / discard) is open above the form: nothing underneath can be used */
  locked?: boolean;
}) {
  const [intent, setIntent] = useState('');
  const [imageUrl, setImageUrl] = useState(listing?.image_url ?? '');
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [uploadStatus, setUploadStatus] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const keepStateRef = useRef<HTMLButtonElement>(null);
  /** the cover uploaded in this session that no saved listing points at yet */
  const pendingUploadRef = useRef<{ url: string; discardToken: string } | null>(null);
  const savedRef = useRef(false);
  const savedImageUrl = listing?.image_url ?? '';
  const idPrefix = useId();
  const [state, action, pending] = useActionState(
    async (previous: FormResult, form: FormData) => {
      try {
        const result = await saveListing(previous, form);
        if (result.success) {
          savedRef.current = true;
          pendingUploadRef.current = null;
          onSaved(result.message);
        }
        return result;
      } finally {
        onPendingChange(false);
      }
    },
    { message: '' }
  );
  useFocusFirstInvalid(formRef, state);

  /** Best-effort cleanup of an upload nobody will save; the server keeps any image a listing still uses. */
  const discardPendingUpload = useCallback(() => {
    const pending = pendingUploadRef.current;
    pendingUploadRef.current = null;
    if (!pending || pending.url === savedImageUrl) return;
    // The server deletes only with the signed token it issued for this upload.
    void fetch('/api/officers/upload', {
      method: 'DELETE',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(pending),
      keepalive: true,
    }).catch(() => {});
  }, [savedImageUrl]);

  // closing, cancelling or discarding unmounts the form: drop an upload that was never saved
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (!savedRef.current) discardPendingUpload();
    };
  }, [discardPendingUpload]);

  const busy = pending || uploading || locked;
  const isEvent = kind === 'event';
  const noun = isEvent ? 'event' : 'opportunity';

  async function handleImageChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setUploadError('');
    setUploadStatus('Uploading image…');
    setUploading(true);
    onPendingChange(true);
    try {
      const payload = new FormData();
      payload.set('kind', kind);
      payload.set('file', file);
      const response = await fetch('/api/officers/upload', { method: 'POST', body: payload });
      const data = (await response.json().catch(() => ({}))) as {
        url?: string;
        discardToken?: string;
        error?: string;
      };
      const uploaded =
        response.ok && data.url && data.discardToken ? { url: data.url, discardToken: data.discardToken } : null;
      if (!mountedRef.current) {
        // the dialog closed mid-upload: nothing can save this image, so remove it again
        if (uploaded) {
          pendingUploadRef.current = uploaded;
          discardPendingUpload();
        }
        return;
      }
      if (!uploaded) {
        setUploadStatus('');
        setUploadError(data.error ?? uploadErrorFor(response.status));
        return;
      }
      discardPendingUpload(); // replacing an unsaved upload
      pendingUploadRef.current = uploaded;
      setImageUrl(uploaded.url);
      setUploadStatus('Image uploaded.');
      onEdited();
    } catch {
      if (!mountedRef.current) return;
      setUploadStatus('');
      setUploadError('Could not upload the image. Try again.');
    } finally {
      if (mountedRef.current) {
        setUploading(false);
        onPendingChange(false);
      }
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget, (event.nativeEvent as SubmitEvent).submitter);
    if (!data.has('published')) data.set('published', listing?.published ? 'on' : 'off');
    setIntent(String(data.get('published')));
    onPendingChange(true);
    startTransition(() => action(data));
  }

  /**
   * Enter in a single-line field (and Ctrl/⌘+Enter anywhere) saves without changing visibility: drafts stay
   * drafts and live listings stay live. Native implicit submission would press the first submit button instead.
   */
  function handleKeyDown(event: KeyboardEvent<HTMLFormElement>) {
    if (event.key !== 'Enter' || event.nativeEvent.isComposing || busy) return;
    const target = event.target as HTMLElement;
    const modifier = event.metaKey || event.ctrlKey;
    const singleLine = target instanceof HTMLInputElement && !['button', 'submit', 'file'].includes(target.type);
    if (!modifier && !singleLine) return;
    event.preventDefault();
    formRef.current?.requestSubmit(keepStateRef.current);
  }

  const fieldId = (name: string) => `${idPrefix}-${name}`;
  const error = (name: string) => state.fieldErrors?.[name];
  const uploadDescribedBy = [
    `${fieldId('image')}-hint`,
    uploadError && `${fieldId('image')}-error`,
    error('imageUrl') && `${fieldId('image')}-field-error`,
  ]
    .filter(Boolean)
    .join(' ');
  const live = Boolean(listing?.published);
  const pendingLabel = (value: 'on' | 'off', idle: string, busyLabel: string) => (
    <>
      {pending && intent === value && <Loader2 aria-hidden className="motion-safe:animate-spin" />}
      {pending && intent === value ? busyLabel : idle}
    </>
  );

  return (
    <form
      ref={formRef}
      noValidate
      inert={locked}
      aria-busy={pending || uploading}
      onChange={onEdited}
      onSubmit={submit}
      onKeyDown={handleKeyDown}
      className="grid min-h-0 grid-rows-[minmax(0,1fr)_auto]"
    >
      <div className="grid content-start gap-4 overflow-y-auto px-5 py-4">
        <input type="hidden" name="id" value={listing?.id ?? ''} />
        <input type="hidden" name="kind" value={kind} />
        <input type="hidden" name="imageUrl" value={imageUrl} />

        <FormField id={fieldId('title')} label="Title" error={error('title')}>
          {(props) => (
            <Input
              {...props}
              name="title"
              maxLength={160}
              defaultValue={listing?.title}
              placeholder={isEvent ? 'Ethical AI Workshop' : 'Student Research Fellow'}
              className={wsInputClass}
              required
            />
          )}
        </FormField>

        <FormField
          id={fieldId('description')}
          label="Description"
          optional
          error={error('description')}
          hint={isEvent ? 'What attendees can expect and any prep needed.' : 'Responsibilities and eligibility.'}
        >
          {(props) => (
            <Textarea
              {...props}
              name="description"
              maxLength={4000}
              defaultValue={listing?.description}
              placeholder={
                isEvent
                  ? 'Share what attendees can expect, who should join, and any prep needed.'
                  : 'Describe responsibilities, eligibility, and how students can get involved.'
              }
              className={wsTextareaClass}
            />
          )}
        </FormField>

        {isEvent ? (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField id={fieldId('startDate')} label="Start date" error={error('startDate')}>
                {(props) => (
                  <Input
                    {...props}
                    type="date"
                    name="startDate"
                    defaultValue={listing?.start_date ?? undefined}
                    className={wsInputClass}
                    required
                  />
                )}
              </FormField>
              <FormField id={fieldId('endDate')} label="End date" optional error={error('endDate')}>
                {(props) => (
                  <Input
                    {...props}
                    type="date"
                    name="endDate"
                    defaultValue={listing?.end_date ?? undefined}
                    className={wsInputClass}
                  />
                )}
              </FormField>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField id={fieldId('time')} label="Time" optional error={error('time')} hint="Pacific time.">
                {(props) => (
                  <Input
                    {...props}
                    name="time"
                    maxLength={100}
                    defaultValue={listing?.time_label}
                    placeholder="5:00–6:00 PM"
                    className={wsInputClass}
                  />
                )}
              </FormField>
              <FormField id={fieldId('location')} label="Location" optional error={error('location')}>
                {(props) => (
                  <Input
                    {...props}
                    name="location"
                    maxLength={250}
                    defaultValue={listing?.location}
                    placeholder="MLK Library 225"
                    className={wsInputClass}
                  />
                )}
              </FormField>
            </div>
          </>
        ) : (
          <FormField
            id={fieldId('endDate')}
            label="Application deadline"
            optional
            error={error('endDate')}
            hint="Leave empty for a rolling deadline. Listings close automatically after this date."
          >
            {(props) => (
              <Input
                {...props}
                type="date"
                name="endDate"
                defaultValue={listing?.end_date ?? undefined}
                className={wsInputClass}
              />
            )}
          </FormField>
        )}

        <FormField
          id={fieldId('link')}
          label={isEvent ? 'RSVP link' : 'Application link'}
          optional
          error={error('link')}
          hint="Must start with https:// or http://"
        >
          {(props) => (
            <Input
              {...props}
              type="url"
              name="link"
              inputMode="url"
              maxLength={2000}
              defaultValue={listing?.link}
              placeholder="https://"
              className={wsInputClass}
            />
          )}
        </FormField>

        <fieldset className="grid gap-2">
          <legend className="mb-1.5 text-[13px] leading-5 font-medium text-ws-text">
            Cover image <span className="font-normal text-ws-muted">(optional)</span>
          </legend>
          {imageUrl ? (
            <div className="overflow-hidden rounded-[var(--ws-radius)] border border-ws-border">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={imageUrl}
                alt="Cover image preview"
                referrerPolicy="no-referrer"
                className="h-36 w-full bg-ws-subtle object-cover"
              />
              <div className="flex flex-wrap items-center gap-1 border-t border-ws-border bg-ws-subtle p-1.5">
                <Button
                  type="button"
                  variant="ws-ghost"
                  size="ws-sm"
                  disabled={busy || !uploadEnabled}
                  aria-describedby={uploadDescribedBy}
                  onClick={() => fileInputRef.current?.click()}
                >
                  {uploading ? <Loader2 aria-hidden className="motion-safe:animate-spin" /> : <RefreshCw aria-hidden />}
                  {uploading ? 'Uploading…' : 'Replace'}
                </Button>
                <Button
                  type="button"
                  variant="ws-ghost"
                  size="ws-sm"
                  disabled={busy}
                  onClick={() => {
                    discardPendingUpload();
                    setImageUrl('');
                    setUploadError('');
                    setUploadStatus('Image removed.');
                    onEdited();
                  }}
                >
                  <X aria-hidden /> Remove
                </Button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              disabled={busy || !uploadEnabled}
              aria-describedby={uploadDescribedBy}
              onClick={() => fileInputRef.current?.click()}
              className="flex min-h-20 w-full cursor-pointer flex-col items-center justify-center gap-1 rounded-[var(--ws-radius)] border border-dashed border-ws-border-strong bg-ws-subtle px-4 py-4 text-center transition-colors duration-100 hover:bg-ws-hover disabled:cursor-not-allowed disabled:opacity-60 motion-reduce:transition-none"
            >
              {uploading ? (
                <Loader2 aria-hidden className="size-4 text-ws-icon motion-safe:animate-spin" />
              ) : (
                <ImagePlus aria-hidden className="size-4 text-ws-icon" />
              )}
              <span className="text-[13px] font-medium text-ws-text">
                {uploading ? 'Uploading…' : 'Upload cover image'}
              </span>
            </button>
          )}
          <input
            ref={fileInputRef}
            type="file"
            tabIndex={-1}
            aria-hidden
            accept="image/png,image/jpeg,image/webp,image/avif"
            className="sr-only"
            disabled={busy || !uploadEnabled}
            onChange={handleImageChange}
          />
          <p id={`${fieldId('image')}-hint`} className="text-xs leading-4 text-ws-muted">
            {uploadEnabled
              ? 'PNG, JPEG, WebP, or AVIF up to 5 MB. Without one, the site uses a generated cover.'
              : 'Image uploads aren’t available right now. Without a cover, the site uses a generated one.'}
          </p>
          <p aria-live="polite" className="sr-only">
            {uploadStatus}
          </p>
          {uploadError && (
            <InlineAlert id={`${fieldId('image')}-error`} tone="error" size="sm">
              {uploadError}
            </InlineAlert>
          )}
          {error('imageUrl') && (
            <InlineAlert id={`${fieldId('image')}-field-error`} tone="error" size="sm">
              {error('imageUrl')}
            </InlineAlert>
          )}
        </fieldset>

        {state.message && !state.success && <InlineAlert tone="error">{state.message}</InlineAlert>}
      </div>

      {/* desktop: [Delete | status] … [Cancel] [secondary] [primary]; phones: actions first, then Delete + Cancel */}
      <DialogFooter className="mx-0 mb-0 flex-row flex-wrap items-center gap-2 rounded-none border-ws-border bg-ws-subtle px-5 py-3 sm:flex-nowrap sm:justify-end">
        {listing && onRequestDelete ? (
          <Button
            type="button"
            variant="ws-danger-ghost"
            size="ws-sm"
            disabled={busy}
            onClick={onRequestDelete}
            className="order-3 h-11 flex-1 sm:order-none sm:mr-auto sm:h-9 sm:flex-none"
          >
            <Trash2 aria-hidden />
            Delete
          </Button>
        ) : (
          <span className="mr-auto text-xs text-ws-muted max-sm:hidden">Not saved yet</span>
        )}
        {onCancel ? (
          <Button
            type="button"
            variant="ws-ghost"
            size="ws"
            className="order-4 flex-1 sm:order-none sm:flex-none"
            disabled={busy}
            onClick={onCancel}
          >
            Cancel
          </Button>
        ) : (
          <DialogClose
            render={
              <Button
                type="button"
                variant="ws-ghost"
                size="ws"
                className="order-4 flex-1 sm:order-none sm:flex-none"
                disabled={busy}
              />
            }
          >
            Cancel
          </DialogClose>
        )}
        <Button
          ref={live ? undefined : keepStateRef}
          type="submit"
          name="published"
          value="off"
          disabled={busy}
          size="ws"
          variant="ws-secondary"
          aria-keyshortcuts={live ? undefined : 'Control+Enter Meta+Enter'}
          className="order-1 flex-1 basis-[calc(50%-0.25rem)] sm:order-none sm:flex-none sm:basis-auto"
        >
          {live ? pendingLabel('off', 'Move to draft', 'Moving…') : pendingLabel('off', 'Save draft', 'Saving…')}
        </Button>
        <Button
          ref={live ? keepStateRef : undefined}
          type="submit"
          name="published"
          value="on"
          disabled={busy}
          size="ws"
          variant="ws-primary"
          aria-keyshortcuts={live ? 'Control+Enter Meta+Enter' : undefined}
          className="order-2 flex-1 basis-[calc(50%-0.25rem)] sm:order-none sm:flex-none sm:basis-auto"
        >
          {live ? pendingLabel('on', 'Save changes', 'Saving…') : pendingLabel('on', `Publish ${noun}`, 'Publishing…')}
        </Button>
      </DialogFooter>
    </form>
  );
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
