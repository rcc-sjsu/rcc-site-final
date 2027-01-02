'use client';

import { siteHref } from '@/lib/officers/dashboard-url';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowUpRight,
  CalendarDays,
  CalendarRange,
  ChevronRight,
  Clock,
  Copy,
  Flag,
  ImagePlus,
  Link2,
  Loader2,
  MapPin,
  Maximize2,
  Minimize2,
  MoreHorizontal,
  RefreshCw,
  Trash2,
  X,
  type LucideIcon,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button, LinkButton } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { toast } from '@/components/ui/sonner';
import { ConfirmDialog } from '@/components/workspace/ConfirmDialog';
import { InlineAlert } from '@/components/workspace/InlineAlert';
import { Kbd, useAppleKeyboard } from '@/components/workspace/Kbd';
import { promiseToast } from '@/components/workspace/promise-toast';
import { pacificToday } from '@/lib/officers/dates';
import { DESCRIPTION_MAX_LENGTH } from '@/lib/officers/description';
import type { DashboardListing } from '@/lib/officers/listings';
import { safeExternalUrl, safeImageUrl } from '@/lib/officers/url';
import { cn } from '@/lib/utils';
import { deleteListing, saveListing, type FormResult } from './actions';
import ImageEditorDialog, { type CropPreset } from './ImageEditorDialog';
import { setListingOpenMode, type ListingOpenMode } from './listing-open-mode';
import { listingHref, listingsHref, listingStatus, statusBadge } from './listing-status';
import TimeRangePicker from './TimeRangePicker';
import { useImageUpload } from './useImageUpload';

// BlockNote touches the DOM as it loads: client only
const DescriptionEditor = dynamic(() => import('./DescriptionEditor'), {
  ssr: false,
  loading: () => <div aria-hidden className="h-24 rounded-[var(--ws-radius)] bg-ws-subtle motion-safe:animate-pulse" />,
});

const COVER_PRESETS: CropPreset[] = [
  { label: '16:9', aspect: 16 / 9 },
  { label: 'Wide', aspect: 16 / 6 },
  { label: 'Original', aspect: null },
];

const crumbClass =
  'rounded-[var(--ws-radius)] px-1.5 py-1 transition-colors duration-100 hover:bg-ws-hover hover:text-ws-text motion-reduce:transition-none';

const ACCEPTED_IMAGES = ['image/png', 'image/jpeg', 'image/webp', 'image/avif'];

type Values = {
  title: string;
  description: string;
  startDate: string;
  endDate: string;
  time: string;
  location: string;
  link: string;
};

const valuesOf = (listing: DashboardListing | null): Values => ({
  title: listing?.title ?? '',
  description: listing?.description ?? '',
  startDate: listing?.start_date ?? '',
  endDate: listing?.end_date ?? '',
  time: listing?.time_label ?? '',
  location: listing?.location ?? '',
  link: listing?.link ?? '',
});

/**
 * A listing as its own page, Notion style: cover, big title, a few properties, then a block editor for the
 * description. Edit in place and save with the buttons or ⌘/Ctrl+S.
 */
export default function ListingEditor({
  kind,
  listing,
  uploadEnabled = false,
  variant = 'page',
  onRequestClose,
  onCreated,
  onDeleted,
  onDirtyChange,
}: {
  kind: DashboardListing['kind'];
  /** null for a listing that hasn't been created yet */
  listing: DashboardListing | null;
  uploadEnabled?: boolean;
  /** `dialog`: shown over the list, with a close button and a way to open it as a page */
  variant?: 'page' | 'dialog';
  onRequestClose?: () => void;
  onCreated?: (id: number) => void;
  onDeleted?: () => void;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const inDialog = variant === 'dialog';
  const router = useRouter();
  const apple = useAppleKeyboard();
  const isEvent = kind === 'event';
  const noun = isEvent ? 'event' : 'opportunity';
  const section = isEvent ? 'Events' : 'Opportunities';
  const backHref = listingsHref(kind);
  const idPrefix = useId();

  const [values, setValues] = useState<Values>(() => valuesOf(listing));
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState<'on' | 'off' | null>(null);
  const [imageBusy, setImageBusy] = useState(false);
  const [result, setResult] = useState<FormResult>({ message: '' });
  const [editingFile, setEditingFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [leaveTo, setLeaveTo] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  /** what the server holds: a dialog keeps editing a listing it just created, so it can't rely on `listing` */
  const [saved, setSaved] = useState(() => ({ id: listing?.id ?? null, published: Boolean(listing?.published) }));
  const fileInputRef = useRef<HTMLInputElement>(null);
  const titleRef = useRef<HTMLTextAreaElement>(null);
  const pageRef = useRef<HTMLDivElement>(null);
  /** bypasses the unsaved-changes guard for navigations this page starts itself */
  const leavingRef = useRef(false);
  /** the open-mode switch that was held back by the unsaved-changes question */
  const leaveModeRef = useRef<ListingOpenMode | null>(null);

  const image = useImageUpload({
    kind,
    savedUrl: listing?.image_url ?? '',
    onChange: () => setDirty(true),
    onBusyChange: setImageBusy,
  });

  const busy = saving !== null || imageBusy || deleting;
  const live = saved.published;
  const status =
    saved.id === null
      ? null
      : listingStatus(
          listing ?? {
            kind,
            published: saved.published,
            start_date: values.startDate || null,
            end_date: values.endDate || null,
          },
          pacificToday()
        );
  const menuListing = saved.id !== null ? { id: saved.id, link: listing?.link ?? '' } : null;
  const fieldError = (name: string) => result.fieldErrors?.[name];
  const update = (field: keyof Values) => (value: string) => {
    setValues((current) => ({ ...current, [field]: value }));
    setDirty(true);
  };

  useEffect(() => onDirtyChange?.(dirty), [dirty, onDirtyChange]);

  // a new listing starts on its title
  useEffect(() => {
    if (!listing) titleRef.current?.focus();
  }, [listing]);

  // grow the title with its text, like a heading
  useEffect(() => {
    const node = titleRef.current;
    if (!node) return;
    node.style.height = 'auto';
    node.style.height = `${node.scrollHeight}px`;
  }, [values.title]);

  // keep the browser from closing the tab (or reloading) over unsaved work
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  // in-app links (sidebar, breadcrumb) ask before leaving unsaved work
  useEffect(() => {
    if (!dirty) return;
    function intercept(event: MouseEvent) {
      if (leavingRef.current || event.defaultPrevented || event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const anchor = (event.target as Element | null)?.closest?.('a[href]');
      if (!(anchor instanceof HTMLAnchorElement) || anchor.target === '_blank' || anchor.hasAttribute('download'))
        return;
      const url = new URL(anchor.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      if (url.pathname === window.location.pathname && url.search === window.location.search) return;
      event.preventDefault();
      event.stopPropagation();
      const mode = anchor.dataset.openMode;
      leaveModeRef.current = mode === 'page' || mode === 'dialog' ? mode : null;
      setLeaveTo(url.pathname + url.search + url.hash);
    }
    document.addEventListener('click', intercept, true);
    return () => document.removeEventListener('click', intercept, true);
  }, [dirty]);

  // ⌘S / Ctrl+S saves without changing whether the listing is live
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key.toLowerCase() !== 's' || !(event.metaKey || event.ctrlKey) || event.altKey) return;
      event.preventDefault();
      if (!busy) void save(live ? 'on' : 'off');
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  function navigate(href: string) {
    leavingRef.current = true;
    router.push(href);
  }

  async function save(published: 'on' | 'off') {
    const data = new FormData();
    data.set('id', saved.id === null ? '' : String(saved.id));
    data.set('kind', kind);
    data.set('title', values.title.trim());
    data.set('description', values.description);
    data.set('startDate', values.startDate);
    data.set('endDate', values.endDate);
    data.set('time', values.time);
    data.set('location', values.location);
    data.set('link', values.link.trim());
    data.set('imageUrl', image.url);
    data.set('published', published);

    setSaving(published);
    try {
      const outcome = await promiseToast(saveListing({ message: '' }, data), {
        loading: published === 'on' ? (live ? 'Saving changes…' : `Publishing ${noun}…`) : 'Saving…',
      });
      setResult(outcome);
      if (!outcome.success) {
        if (outcome.fieldErrors) {
          requestAnimationFrame(() => pageRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
        }
        return;
      }
      image.markSaved();
      setDirty(false);
      const created = saved.id === null && outcome.id ? outcome.id : null;
      setSaved((current) => ({ id: current.id ?? outcome.id ?? null, published: published === 'on' }));
      if (created !== null && !inDialog) {
        leavingRef.current = true;
        router.replace(listingHref(kind, created));
        return;
      }
      if (created !== null) onCreated?.(created);
      router.refresh();
    } finally {
      setSaving(null);
    }
  }

  async function remove() {
    if (saved.id === null) return;
    const data = new FormData();
    data.set('id', String(saved.id));
    data.set('kind', kind);
    setDeleting(true);
    const outcome = await promiseToast(deleteListing({ message: '' }, data), { loading: `Deleting ${noun}…` });
    setDeleting(false);
    if (outcome.success) {
      setConfirmDelete(false);
      setDirty(false);
      if (inDialog) {
        onDeleted?.();
        router.refresh();
      } else navigate(backHref);
    }
  }

  async function copyLink() {
    if (!menuListing?.link) return;
    try {
      await navigator.clipboard.writeText(menuListing.link);
      toast.success(`${isEvent ? 'RSVP' : 'Application'} link copied.`);
    } catch {
      toast.error('Could not copy the link. Select it on the page and copy it.');
    }
  }

  function pickFile(file: File | undefined) {
    if (!file) return;
    if (!ACCEPTED_IMAGES.includes(file.type)) {
      toast.error('Use a PNG, JPEG, WebP, or AVIF image.');
      return;
    }
    setEditingFile(file);
  }

  const canUpload = uploadEnabled && !busy;
  const coverSrc = safeImageUrl(image.url);
  const linkHref = safeExternalUrl(values.link);

  return (
    <div ref={pageRef} className={inDialog ? 'flex h-full min-h-0 flex-col' : 'pb-24'}>
      {/* top bar: breadcrumb left, state and actions right */}
      <div
        className={cn(
          'flex flex-wrap items-center justify-between gap-x-4 gap-y-2',
          inDialog ? 'shrink-0 border-b border-ws-border py-2.5 pr-3 pl-4 sm:pl-5' : 'mb-6'
        )}
      >
        <nav aria-label="Breadcrumb" className="min-w-0">
          <ol className="flex min-w-0 items-center gap-1 text-[13px] text-ws-muted">
            <li className="shrink-0">
              {inDialog ? (
                <button type="button" onClick={onRequestClose} className={crumbClass}>
                  {section}
                </button>
              ) : (
                <Link href={backHref} className={crumbClass}>
                  {section}
                </Link>
              )}
            </li>
            <li aria-hidden className="shrink-0">
              <ChevronRight className="size-3.5 text-ws-icon" />
            </li>
            <li aria-current="page" className="min-w-0 truncate px-1.5 font-medium text-ws-text">
              {values.title.trim() || (saved.id === null ? `New ${noun}` : 'Untitled')}
            </li>
          </ol>
        </nav>

        <div className="flex flex-wrap items-center gap-2">
          {status && <Badge variant={statusBadge[status]}>{status}</Badge>}
          <span aria-live="polite" className="text-xs text-ws-muted">
            {dirty ? 'Unsaved changes' : saved.id === null ? 'Not saved yet' : ''}
          </span>
          <Button
            type="button"
            variant="ws-secondary"
            size="ws"
            disabled={busy}
            onClick={() => void save('off')}
            aria-keyshortcuts={live ? undefined : 'Meta+S Control+S'}
          >
            {saving === 'off' && <Loader2 aria-hidden className="motion-safe:animate-spin" />}
            {live ? 'Move to draft' : 'Save draft'}
          </Button>
          <Button
            type="button"
            variant="ws-primary"
            size="ws"
            disabled={busy}
            onClick={() => void save('on')}
            aria-keyshortcuts={live ? 'Meta+S Control+S' : undefined}
          >
            {saving === 'on' && <Loader2 aria-hidden className="motion-safe:animate-spin" />}
            {live ? 'Save changes' : 'Publish'}
          </Button>
          {menuListing && (
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    type="button"
                    variant="ws-ghost"
                    size="ws-icon"
                    aria-label={`More actions for this ${noun}`}
                    className="text-ws-icon"
                  />
                }
              >
                <MoreHorizontal aria-hidden />
              </DropdownMenuTrigger>
              <DropdownMenuContent data-workspace="" align="end" className="w-52 p-1 shadow-ws-overlay">
                {status === 'Published' && (
                  <DropdownMenuItem
                    className="min-h-11 text-[13px] sm:min-h-8"
                    render={
                      <a
                        href={siteHref(isEvent ? '/events' : '/opportunities')}
                        target="_blank"
                        rel="noopener noreferrer"
                      />
                    }
                  >
                    <ArrowUpRight aria-hidden />
                    View on website
                    <span className="sr-only">(opens in a new tab)</span>
                  </DropdownMenuItem>
                )}
                {menuListing.link && (
                  <DropdownMenuItem className="min-h-11 text-[13px] sm:min-h-8" onClick={copyLink}>
                    <Copy aria-hidden />
                    Copy {isEvent ? 'RSVP' : 'application'} link
                  </DropdownMenuItem>
                )}
                {(status === 'Published' || menuListing.link) && <DropdownMenuSeparator />}
                <DropdownMenuItem
                  variant="destructive"
                  className="min-h-11 text-[13px] sm:min-h-8"
                  onClick={() => setConfirmDelete(true)}
                >
                  <Trash2 aria-hidden />
                  Delete {noun}…
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          {saved.id !== null && (
            <LinkButton
              variant="ws-ghost"
              size="ws-icon"
              href={
                inDialog
                  ? listingHref(kind, saved.id)
                  : `${backHref}${backHref.includes('?') ? '&' : '?'}open=${saved.id}`
              }
              data-open-mode={inDialog ? 'page' : 'dialog'}
              onClick={() => setListingOpenMode(inDialog ? 'page' : 'dialog')}
              aria-label={inDialog ? 'Open as a full page' : 'Open in a dialog'}
              title={inDialog ? 'Open as a full page' : 'Open in a dialog'}
              className="text-ws-icon"
            >
              {inDialog ? <Maximize2 aria-hidden /> : <Minimize2 aria-hidden />}
            </LinkButton>
          )}
          {inDialog && (
            <Button
              type="button"
              variant="ws-ghost"
              size="ws-icon"
              aria-label="Close"
              onClick={onRequestClose}
              className="text-ws-icon"
            >
              <X aria-hidden />
            </Button>
          )}
        </div>
      </div>

      <div className={inDialog ? 'min-h-0 flex-1 overflow-y-auto px-4 pt-6 pb-16 sm:px-16' : undefined}>
        {/* cover: drop or choose an image, then crop it before it uploads */}
        <section aria-label="Cover image" className="mb-6">
          {coverSrc ? (
            <div
              className={cn(
                'group/cover relative overflow-hidden rounded-[var(--ws-radius-lg)] border border-ws-border',
                dragging && 'ring-2 ring-ws-accent'
              )}
              onDragOver={(event) => {
                if (!canUpload) return;
                event.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(event) => {
                if (!canUpload) return;
                event.preventDefault();
                setDragging(false);
                pickFile(event.dataTransfer.files[0]);
              }}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={coverSrc}
                alt=""
                referrerPolicy="no-referrer"
                className="aspect-[16/6] w-full bg-ws-subtle object-cover"
              />
              <div className="absolute right-2 bottom-2 flex gap-1 opacity-100 transition-opacity duration-100 sm:opacity-0 sm:group-focus-within/cover:opacity-100 sm:group-hover/cover:opacity-100 motion-reduce:transition-none">
                <Button
                  type="button"
                  variant="ws-secondary"
                  size="ws-sm"
                  disabled={!canUpload}
                  onClick={() => fileInputRef.current?.click()}
                >
                  {image.uploading ? (
                    <Loader2 aria-hidden className="motion-safe:animate-spin" />
                  ) : (
                    <RefreshCw aria-hidden />
                  )}
                  {image.uploading ? 'Uploading…' : 'Change cover'}
                </Button>
                <Button type="button" variant="ws-secondary" size="ws-sm" disabled={busy} onClick={image.remove}>
                  <X aria-hidden /> Remove
                </Button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              disabled={!canUpload}
              onClick={() => fileInputRef.current?.click()}
              onDragOver={(event) => {
                if (!canUpload) return;
                event.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(event) => {
                if (!canUpload) return;
                event.preventDefault();
                setDragging(false);
                pickFile(event.dataTransfer.files[0]);
              }}
              className={cn(
                'flex w-full cursor-pointer items-center justify-center gap-2 rounded-[var(--ws-radius-lg)] border border-dashed border-ws-border-strong px-4 py-6 text-[13px] text-ws-muted transition-colors duration-100 hover:bg-ws-hover hover:text-ws-text disabled:cursor-not-allowed disabled:opacity-60 motion-reduce:transition-none',
                dragging && 'border-ws-accent bg-ws-selected text-ws-text'
              )}
            >
              {image.uploading ? (
                <Loader2 aria-hidden className="size-4 motion-safe:animate-spin" />
              ) : (
                <ImagePlus aria-hidden className="size-4" />
              )}
              {image.uploading
                ? 'Uploading…'
                : uploadEnabled
                  ? dragging
                    ? 'Drop to add a cover'
                    : 'Add a cover: drop an image or click to choose'
                  : 'Cover uploads aren’t available right now'}
            </button>
          )}
          <input
            ref={fileInputRef}
            type="file"
            tabIndex={-1}
            aria-hidden
            accept={ACCEPTED_IMAGES.join(',')}
            className="sr-only"
            disabled={!canUpload}
            onChange={(event) => {
              pickFile(event.target.files?.[0]);
              event.target.value = '';
            }}
          />
          <p aria-live="polite" className="sr-only">
            {image.status}
          </p>
          {(image.error || fieldError('imageUrl')) && (
            <InlineAlert tone="error" size="sm" className="mt-2">
              {image.error || fieldError('imageUrl')}
            </InlineAlert>
          )}
        </section>

        <div className="mx-auto max-w-3xl">
          {/* title */}
          <label htmlFor={`${idPrefix}-title`} className="sr-only">
            Title
          </label>
          <textarea
            ref={titleRef}
            data-listing-title=""
            id={`${idPrefix}-title`}
            rows={1}
            maxLength={160}
            value={values.title}
            placeholder="Untitled"
            aria-invalid={Boolean(fieldError('title'))}
            aria-describedby={fieldError('title') ? `${idPrefix}-title-error` : undefined}
            onChange={(event) => update('title')(event.target.value.replace(/\n/g, ' '))}
            onKeyDown={(event) => {
              // Enter moves on to the description instead of adding a line break
              if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                event.preventDefault();
                pageRef.current?.querySelector<HTMLElement>('.bn-editor')?.focus();
              }
            }}
            className="w-full resize-none overflow-hidden bg-transparent text-3xl leading-tight font-bold tracking-tight text-ws-text outline-none placeholder:text-ws-border-strong sm:text-4xl"
          />
          {fieldError('title') && (
            <p id={`${idPrefix}-title-error`} className="mt-1 text-[13px] text-ws-danger">
              {fieldError('title')}
            </p>
          )}

          {/* properties */}
          <dl className="mt-5 grid gap-0.5 border-b border-ws-border pb-5">
            {isEvent ? (
              <>
                <Property icon={CalendarDays} label="Date" id={`${idPrefix}-startDate`} error={fieldError('startDate')}>
                  <PropertyInput
                    type="date"
                    id={`${idPrefix}-startDate`}
                    value={values.startDate}
                    onValue={update('startDate')}
                    invalid={Boolean(fieldError('startDate'))}
                    required
                  />
                </Property>
                <Property
                  icon={CalendarRange}
                  label="End date"
                  id={`${idPrefix}-endDate`}
                  error={fieldError('endDate')}
                >
                  <PropertyInput
                    type="date"
                    id={`${idPrefix}-endDate`}
                    value={values.endDate}
                    onValue={update('endDate')}
                    invalid={Boolean(fieldError('endDate'))}
                    min={values.startDate || undefined}
                  />
                </Property>
                <Property icon={Clock} label="Time" id={`${idPrefix}-time`} error={fieldError('time')}>
                  <TimeRangePicker
                    id={`${idPrefix}-time`}
                    value={values.time}
                    onChange={update('time')}
                    invalid={Boolean(fieldError('time'))}
                  />
                </Property>
                <Property icon={MapPin} label="Location" id={`${idPrefix}-location`} error={fieldError('location')}>
                  <PropertyInput
                    id={`${idPrefix}-location`}
                    value={values.location}
                    onValue={update('location')}
                    invalid={Boolean(fieldError('location'))}
                    maxLength={250}
                    placeholder="MLK Library 225"
                  />
                </Property>
              </>
            ) : (
              <Property
                icon={Flag}
                label="Deadline"
                id={`${idPrefix}-endDate`}
                error={fieldError('endDate')}
                hint="Empty means rolling. The listing closes after this date."
              >
                <PropertyInput
                  type="date"
                  id={`${idPrefix}-endDate`}
                  value={values.endDate}
                  onValue={update('endDate')}
                  invalid={Boolean(fieldError('endDate'))}
                />
              </Property>
            )}
            <Property
              icon={Link2}
              label={isEvent ? 'RSVP link' : 'Apply link'}
              id={`${idPrefix}-link`}
              error={fieldError('link')}
              after={
                linkHref && (
                  <a
                    href={linkHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label="Open link in a new tab"
                    className="rounded-[var(--ws-radius)] p-1.5 text-ws-icon hover:bg-ws-hover hover:text-ws-text"
                  >
                    <ArrowUpRight aria-hidden className="size-3.5" />
                  </a>
                )
              }
            >
              <PropertyInput
                type="url"
                inputMode="url"
                id={`${idPrefix}-link`}
                value={values.link}
                onValue={update('link')}
                invalid={Boolean(fieldError('link'))}
                maxLength={2000}
                placeholder="https://"
              />
            </Property>
          </dl>

          {/* description */}
          <div className="mt-6">
            <DescriptionEditor
              markdown={values.description}
              onChange={update('description')}
              placeholder={
                isEvent
                  ? 'What attendees can expect, who should come, anything to prepare. Type “/” for blocks.'
                  : 'Responsibilities, eligibility, how to apply. Type “/” for blocks.'
              }
            />
            {values.description.length > DESCRIPTION_MAX_LENGTH * 0.9 && (
              <p
                className={cn(
                  'mt-2 text-xs tabular-nums',
                  values.description.length > DESCRIPTION_MAX_LENGTH ? 'text-ws-danger' : 'text-ws-muted'
                )}
              >
                {values.description.length.toLocaleString('en-US')} / {DESCRIPTION_MAX_LENGTH.toLocaleString('en-US')}{' '}
                characters
              </p>
            )}
            {fieldError('description') && (
              <p className="mt-1 text-[13px] text-ws-danger">{fieldError('description')}</p>
            )}
          </div>

          {result.message && !result.success && !result.fieldErrors && (
            <InlineAlert tone="error" className="mt-6">
              {result.message}
            </InlineAlert>
          )}

          <p className="mt-10 hidden items-center gap-1.5 text-xs text-ws-muted sm:flex">
            <Kbd>{apple ? '⌘' : 'Ctrl'}</Kbd>
            <Kbd>S</Kbd> save · <Kbd>/</Kbd> in the description for headings, lists, quotes and more
          </p>
        </div>
      </div>

      <ImageEditorDialog
        file={editingFile}
        presets={COVER_PRESETS}
        onCancel={() => setEditingFile(null)}
        onConfirm={(file) => {
          setEditingFile(null);
          void image.upload(file);
        }}
      />

      <ConfirmDialog
        open={leaveTo !== null}
        title="Leave without saving?"
        description={`Your changes to this ${noun} haven’t been saved.`}
        cancelLabel="Keep editing"
        confirmLabel="Discard changes"
        onCancel={() => setLeaveTo(null)}
        onConfirm={() => {
          const href = leaveTo;
          setLeaveTo(null);
          if (leaveModeRef.current) setListingOpenMode(leaveModeRef.current);
          if (href) navigate(href);
        }}
      />

      <ConfirmDialog
        open={confirmDelete}
        title={`Delete this ${noun}?`}
        description={`“${values.title.trim() || listing?.title || 'Untitled'}” will be removed from the dashboard and the website. This can’t be undone.`}
        cancelLabel="Cancel"
        confirmLabel={deleting ? 'Deleting…' : `Delete ${noun}`}
        pending={deleting}
        onCancel={() => setConfirmDelete(false)}
        onConfirm={() => void remove()}
      />
    </div>
  );
}

function Property({
  icon: Icon,
  label,
  id,
  error,
  hint,
  after,
  children,
}: {
  icon: LucideIcon;
  label: string;
  id: string;
  error?: string;
  hint?: string;
  after?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="grid grid-cols-[7.5rem_minmax(0,1fr)] items-start gap-2 sm:grid-cols-[9rem_minmax(0,1fr)]">
      <dt className="flex h-9 items-center gap-2 text-[13px] text-ws-muted">
        <Icon aria-hidden className="size-3.5 shrink-0 text-ws-icon" />
        <label htmlFor={id}>{label}</label>
      </dt>
      <dd className="min-w-0">
        <div className="flex items-center gap-1">
          {children}
          {after}
        </div>
        {hint && !error && <p className="px-2 pb-1 text-xs text-ws-muted">{hint}</p>}
        {error && (
          <p id={`${id}-error`} className="px-2 pb-1 text-xs text-ws-danger">
            {error}
          </p>
        )}
      </dd>
    </div>
  );
}

function PropertyInput({
  id,
  value,
  onValue,
  invalid,
  className,
  ...props
}: Omit<React.ComponentProps<'input'>, 'value' | 'onChange'> & {
  id: string;
  value: string;
  onValue: (value: string) => void;
  invalid?: boolean;
}) {
  return (
    <input
      {...props}
      id={id}
      value={value}
      aria-invalid={invalid || undefined}
      aria-describedby={invalid ? `${id}-error` : undefined}
      onChange={(event) => onValue(event.target.value)}
      placeholder={props.placeholder ?? 'Empty'}
      className={cn(
        'h-9 w-full min-w-0 rounded-[var(--ws-radius)] bg-transparent px-2 text-sm text-ws-text outline-none transition-colors duration-100 placeholder:text-ws-muted/70 motion-reduce:transition-none',
        'hover:bg-ws-hover focus:bg-ws-hover focus-visible:ring-2 focus-visible:ring-ws-accent/40',
        invalid && 'ring-1 ring-ws-danger',
        className
      )}
    />
  );
}
