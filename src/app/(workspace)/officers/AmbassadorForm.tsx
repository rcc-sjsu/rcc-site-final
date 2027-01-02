'use client';

import {
  startTransition,
  useActionState,
  useEffect,
  useId,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import { ImagePlus, Loader2, RefreshCw, UserRound, X } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { FormField, wsInputClass } from '@/components/workspace/FormField';
import { InlineAlert } from '@/components/workspace/InlineAlert';
import type { AmbassadorTeam, OfficerAmbassador } from '@/lib/officers/ambassadors';
import type { FormResult } from '@/lib/officers/form-actions';
import { cn } from '@/lib/utils';
import { saveAmbassador } from './ambassador-actions';
import ImageEditorDialog, { type CropPreset } from './ImageEditorDialog';
import { useImageUpload } from './useImageUpload';

// the public card shows headshots at 4:5
const HEADSHOT_PRESETS: CropPreset[] = [
  { label: '4:5', aspect: 4 / 5 },
  { label: 'Square', aspect: 1 },
  { label: 'Original', aspect: null },
];
const ACCEPTED_IMAGES = ['image/png', 'image/jpeg', 'image/webp', 'image/avif'];

export type SemesterOption = { value: string; label: string; upcoming: boolean };

const selectClass = cn(wsInputClass, 'w-full appearance-auto border pr-2');

/** Create / edit dialog for one ambassador. Controlled, so it can open from the header button or a row menu. */
export function AmbassadorDialog({
  open,
  onOpenChange,
  ambassador,
  teams,
  semesters,
  defaultSemester,
  canRenameStudents = false,
  uploadEnabled,
  onSaved,
  returnFocus,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** omitted for a new ambassador */
  ambassador?: OfficerAmbassador;
  teams: AmbassadorTeam[];
  semesters: SemesterOption[];
  defaultSemester: string;
  canRenameStudents?: boolean;
  uploadEnabled: boolean;
  onSaved: (message: string) => void;
  returnFocus: () => HTMLElement | null;
}) {
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const keepRef = useRef<HTMLButtonElement>(null);
  const returnRef = useRef<HTMLElement | null>(null);
  const restoreRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    if (confirmDiscard) {
      requestAnimationFrame(() => keepRef.current?.focus());
      return;
    }
    const target = restoreRef.current;
    restoreRef.current = null;
    if (target?.isConnected) target.focus();
  }, [open, confirmDiscard]);

  function closeNow() {
    setConfirmDiscard(false);
    setDirty(false);
    onOpenChange(false);
  }

  function keepEditing() {
    restoreRef.current = returnRef.current;
    returnRef.current = null;
    setConfirmDiscard(false);
  }

  function requestClose(reason?: string) {
    if (busy) return;
    if (confirmDiscard) {
      if (reason === 'escape-key') keepEditing();
      return;
    }
    if (dirty) {
      const active = document.activeElement;
      returnRef.current = active instanceof HTMLElement && active !== document.body ? active : null;
      setConfirmDiscard(true);
      return;
    }
    closeNow();
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(value, details) => {
        if (value) onOpenChange(true);
        else requestClose(details.reason);
      }}
    >
      <DialogContent
        data-workspace=""
        showCloseButton={!busy}
        finalFocus={() => returnFocus() ?? true}
        className="max-h-[min(44rem,calc(100dvh-2rem))] grid-rows-[auto_auto_minmax(0,1fr)] gap-0 overflow-hidden rounded-[var(--ws-radius-lg)] p-0 shadow-ws-overlay ring-ws-border sm:max-w-xl"
      >
        <DialogHeader className="gap-1 border-b border-ws-border px-5 py-4 pr-14">
          <div className="flex flex-wrap items-center gap-2">
            <DialogTitle className="text-base font-semibold text-ws-text">
              {ambassador ? 'Edit ambassador' : 'New ambassador'}
            </DialogTitle>
            {ambassador && dirty && <Badge variant="ws-warning">Unsaved</Badge>}
          </div>
          <DialogDescription className="text-[13px] [overflow-wrap:anywhere] text-ws-muted">
            {ambassador
              ? `${ambassador.fullName} · ${ambassador.teamName}`
              : 'Add a student to a team for one semester. Name, role, and headshot appear on the public page.'}
          </DialogDescription>
        </DialogHeader>
        {confirmDiscard ? (
          <div
            role="alertdialog"
            aria-label="Discard changes"
            className="flex flex-wrap items-center justify-between gap-3 border-b border-ws-warning-border bg-ws-warning-subtle px-5 py-3"
          >
            <span className="text-[13px] font-medium text-ws-text">Discard your unsaved changes?</span>
            <div className="flex items-center gap-2">
              <Button ref={keepRef} type="button" variant="ws-secondary" size="ws-sm" onClick={keepEditing}>
                Keep editing
              </Button>
              <Button type="button" variant="ws-danger" size="ws-sm" onClick={closeNow}>
                Discard
              </Button>
            </div>
          </div>
        ) : (
          <div />
        )}
        <AmbassadorForm
          ambassador={ambassador}
          teams={teams}
          semesters={semesters}
          defaultSemester={defaultSemester}
          canRenameStudents={canRenameStudents}
          uploadEnabled={uploadEnabled}
          locked={confirmDiscard}
          onBusyChange={setBusy}
          onEdited={() => setDirty(true)}
          onCancel={() => requestClose()}
          onSaved={(message) => {
            closeNow();
            onSaved(message);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

function AmbassadorForm({
  ambassador,
  teams,
  semesters,
  defaultSemester,
  canRenameStudents,
  uploadEnabled,
  locked,
  onBusyChange,
  onEdited,
  onCancel,
  onSaved,
}: {
  ambassador?: OfficerAmbassador;
  teams: AmbassadorTeam[];
  semesters: SemesterOption[];
  defaultSemester: string;
  canRenameStudents: boolean;
  uploadEnabled: boolean;
  /** the discard prompt is open above the form: nothing underneath can be used or submitted */
  locked: boolean;
  onBusyChange: (busy: boolean) => void;
  onEdited: () => void;
  onCancel: () => void;
  onSaved: (message: string) => void;
}) {
  const idPrefix = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [editingFile, setEditingFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const headshot = useImageUpload({
    kind: 'ambassador',
    savedUrl: ambassador?.headshotUrl ?? '',
    onChange: onEdited,
    onBusyChange,
  });
  const [state, action, pending] = useActionState(
    async (previous: FormResult, form: FormData) => {
      try {
        const result = await saveAmbassador(previous, form);
        if (result.success) {
          headshot.markSaved();
          onSaved(result.message);
        }
        return result;
      } finally {
        onBusyChange(false);
      }
    },
    { message: '' }
  );

  // after a rejected save, put the keyboard on the first field that needs attention
  useEffect(() => {
    if (!state.fieldErrors || !Object.values(state.fieldErrors).some(Boolean)) return;
    formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [state]);

  const busy = pending || headshot.uploading || locked;
  const [nameDraft, setNameDraft] = useState(ambassador?.fullName ?? '');
  const renaming = Boolean(ambassador && nameDraft.trim() && nameDraft.trim() !== ambassador.fullName.trim());
  const fieldId = (name: string) => `${idPrefix}-${name}`;
  const error = (name: string) => state.fieldErrors?.[name];
  const hintId = `${fieldId('headshot')}-hint`;
  const uploadErrorId = `${fieldId('headshot')}-error`;
  const headshotFieldErrorId = `${fieldId('headshot')}-field-error`;
  const uploadDescribedBy = [hintId, headshot.error && uploadErrorId, error('headshotUrl') && headshotFieldErrorId]
    .filter(Boolean)
    .join(' ');
  // a semester can be moved only within the editable range; keep an out-of-range original visible
  const semesterOptions =
    ambassador && !semesters.some((option) => option.value === ambassador.semester)
      ? [...semesters, { value: ambassador.semester, label: ambassador.semester, upcoming: false }]
      : semesters;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    onBusyChange(true);
    // submitting through a transition keeps the typed values if the server rejects them
    startTransition(() => action(data));
  }

  /** a chosen or dropped photo opens in the crop editor first; it uploads once confirmed */
  function pickFile(file: File | undefined) {
    if (file && ACCEPTED_IMAGES.includes(file.type)) setEditingFile(file);
  }

  function handleFile(event: ChangeEvent<HTMLInputElement>) {
    pickFile(event.target.files?.[0]);
    event.target.value = '';
  }

  const canDrop = !busy && uploadEnabled;

  /** Ctrl/⌘+Enter saves from anywhere in the form, Enter from a single-line field. */
  function handleKeyDown(event: KeyboardEvent<HTMLFormElement>) {
    if (event.key !== 'Enter' || event.nativeEvent.isComposing || busy) return;
    const target = event.target as HTMLElement;
    const singleLine = target instanceof HTMLInputElement && !['button', 'submit', 'file'].includes(target.type);
    if (!(event.metaKey || event.ctrlKey) && !singleLine) return;
    event.preventDefault();
    formRef.current?.requestSubmit();
  }

  return (
    <form
      ref={formRef}
      noValidate
      inert={locked}
      aria-busy={pending || headshot.uploading}
      onChange={onEdited}
      onSubmit={submit}
      onKeyDown={handleKeyDown}
      className="grid min-h-0 grid-rows-[minmax(0,1fr)_auto]"
    >
      <div className="grid content-start gap-4 overflow-y-auto px-5 py-4">
        {ambassador && (
          <>
            <input type="hidden" name="student" value={ambassador.student} />
            <input type="hidden" name="originalTeam" value={ambassador.team} />
            <input type="hidden" name="originalSemester" value={ambassador.semester} />
          </>
        )}
        <input type="hidden" name="headshotUrl" value={headshot.url} />

        <FormField id={fieldId('fullName')} label="Full name" error={error('fullName')}>
          {(props) => (
            <Input
              {...props}
              name="fullName"
              maxLength={120}
              autoComplete="off"
              defaultValue={ambassador?.fullName}
              onChange={(event) => setNameDraft(event.target.value)}
              placeholder="Alex Rivera"
              className={wsInputClass}
              required
            />
          )}
        </FormField>

        {renaming && canRenameStudents && (
          <div className="-mt-2 grid gap-0.5">
            <label className="flex min-h-11 cursor-pointer items-center gap-2 text-[13px] font-medium text-ws-text sm:min-h-8">
              <input
                type="checkbox"
                name="renameStudent"
                aria-describedby={`${fieldId('renameStudent')}-hint`}
                className="size-4 shrink-0 accent-[var(--ws-accent)]"
              />
              Rename everywhere
            </label>
            <p id={`${fieldId('renameStudent')}-hint`} className="pl-6 text-xs leading-4 text-ws-muted">
              This person’s name is shared across all semesters.
            </p>
          </div>
        )}

        {ambassador ? (
          <div className="grid gap-1.5">
            <span className="text-[13px] leading-5 font-medium text-ws-text">Email</span>
            <p className="text-sm break-all text-ws-muted">{ambassador.email || 'No email on file'}</p>
            <p className="text-xs leading-4 text-ws-muted">Not shown publicly.</p>
          </div>
        ) : (
          <FormField
            id={fieldId('email')}
            label="Student email"
            error={error('email')}
            hint="Not shown publicly. Used to match the same student across semesters."
          >
            {(props) => (
              <Input
                {...props}
                type="email"
                name="email"
                inputMode="email"
                autoComplete="off"
                maxLength={254}
                placeholder="alex.rivera@sjsu.edu"
                className={wsInputClass}
                required
              />
            )}
          </FormField>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <FormField id={fieldId('team')} label="Team" error={error('team')}>
            {(props) => (
              <select
                {...props}
                name="team"
                defaultValue={ambassador?.team ?? teams[0]?.id}
                className={selectClass}
                required
              >
                {teams.map((team) => (
                  <option key={team.id} value={team.id}>
                    {team.name}
                  </option>
                ))}
              </select>
            )}
          </FormField>
          <FormField id={fieldId('semester')} label="Semester" error={error('semester')}>
            {(props) => (
              <select
                {...props}
                name="semester"
                defaultValue={ambassador?.semester ?? defaultSemester}
                className={selectClass}
                required
              >
                {semesterOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                    {option.upcoming ? ' (upcoming)' : ''}
                  </option>
                ))}
              </select>
            )}
          </FormField>
        </div>

        <FormField
          id={fieldId('role')}
          label="Role"
          error={error('role')}
          hint="For example “Ambassador” or “Team Lead”."
        >
          {(props) => (
            <Input
              {...props}
              name="role"
              maxLength={80}
              defaultValue={ambassador?.role ?? 'Ambassador'}
              className={wsInputClass}
              required
            />
          )}
        </FormField>

        <fieldset className="grid gap-2">
          <legend className="mb-1.5 text-[13px] leading-5 font-medium text-ws-text">
            Headshot <span className="font-normal text-ws-muted">(optional)</span>
          </legend>
          <div className="flex items-center gap-4">
            <div
              onDragOver={(event) => {
                if (!canDrop) return;
                event.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(event) => {
                if (!canDrop) return;
                event.preventDefault();
                setDragging(false);
                pickFile(event.dataTransfer.files[0]);
              }}
              className={cn(
                'flex h-30 w-24 shrink-0 items-center justify-center overflow-hidden rounded-[var(--ws-radius)] border border-ws-border bg-ws-subtle',
                dragging && 'border-ws-accent ring-2 ring-ws-accent/40'
              )}
            >
              {headshot.url ? (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={headshot.url}
                  alt="Headshot preview"
                  referrerPolicy="no-referrer"
                  className="size-full object-cover object-top"
                />
              ) : (
                <UserRound aria-hidden className="size-8 text-ws-icon" />
              )}
            </div>
            <div className="flex flex-wrap items-center gap-1">
              <Button
                type="button"
                variant="ws-secondary"
                size="ws-sm"
                disabled={busy || !uploadEnabled}
                aria-describedby={uploadDescribedBy}
                onClick={() => fileInputRef.current?.click()}
              >
                {headshot.uploading ? (
                  <Loader2 aria-hidden className="motion-safe:animate-spin" />
                ) : headshot.url ? (
                  <RefreshCw aria-hidden />
                ) : (
                  <ImagePlus aria-hidden />
                )}
                {headshot.uploading ? 'Uploading…' : headshot.url ? 'Replace' : 'Upload headshot'}
              </Button>
              {headshot.url && (
                <Button type="button" variant="ws-ghost" size="ws-sm" disabled={busy} onClick={headshot.remove}>
                  <X aria-hidden /> Remove
                </Button>
              )}
            </div>
          </div>
          <input
            ref={fileInputRef}
            type="file"
            tabIndex={-1}
            aria-hidden
            accept="image/png,image/jpeg,image/webp,image/avif"
            className="sr-only"
            disabled={busy || !uploadEnabled}
            onChange={handleFile}
          />
          <ImageEditorDialog
            file={editingFile}
            presets={HEADSHOT_PRESETS}
            onCancel={() => setEditingFile(null)}
            onConfirm={(file) => {
              setEditingFile(null);
              void headshot.upload(file);
            }}
          />
          <p id={hintId} className="text-xs leading-4 text-ws-muted">
            {uploadEnabled
              ? 'Drop a photo on the preview or upload one, then crop it. PNG, JPEG, WebP, or AVIF. Without one, the site shows initials.'
              : 'Image uploads aren’t available right now. Without a headshot, the site shows initials.'}
          </p>
          <p aria-live="polite" className="sr-only">
            {headshot.status}
          </p>
          {headshot.error && (
            <InlineAlert id={uploadErrorId} tone="error" size="sm">
              {headshot.error}
            </InlineAlert>
          )}
          {error('headshotUrl') && (
            <InlineAlert id={headshotFieldErrorId} tone="error" size="sm">
              {error('headshotUrl')}
            </InlineAlert>
          )}
        </fieldset>

        <FormField
          id={fieldId('linkedinUrl')}
          label="LinkedIn profile"
          optional
          error={error('linkedinUrl')}
          hint="An https://www.linkedin.com/in/… link."
        >
          {(props) => (
            <Input
              {...props}
              type="url"
              name="linkedinUrl"
              inputMode="url"
              maxLength={2000}
              defaultValue={ambassador?.linkedinUrl ?? ''}
              placeholder="https://www.linkedin.com/in/"
              className={wsInputClass}
            />
          )}
        </FormField>

        {state.message && !state.success && <InlineAlert tone="error">{state.message}</InlineAlert>}
      </div>

      <DialogFooter className="mx-0 mb-0 flex-row flex-wrap items-center gap-2 rounded-none border-ws-border bg-ws-subtle px-5 py-3 sm:flex-nowrap sm:justify-end">
        {!ambassador && <span className="mr-auto text-xs text-ws-muted max-sm:hidden">Not saved yet</span>}
        <Button
          type="button"
          variant="ws-ghost"
          size="ws"
          className="order-2 flex-1 sm:order-none sm:flex-none"
          disabled={busy}
          onClick={onCancel}
        >
          Cancel
        </Button>
        <Button
          type="submit"
          variant="ws-primary"
          size="ws"
          disabled={busy}
          aria-keyshortcuts="Control+Enter Meta+Enter"
          className="order-1 flex-1 basis-full sm:order-none sm:flex-none sm:basis-auto"
        >
          {pending && <Loader2 aria-hidden className="motion-safe:animate-spin" />}
          {pending ? 'Saving…' : ambassador ? 'Save changes' : 'Add ambassador'}
        </Button>
      </DialogFooter>
    </form>
  );
}
