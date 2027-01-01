'use client';

import { useActionState, useEffect, useRef, useState } from 'react';
import {
  ArrowUpRight,
  BriefcaseBusiness,
  CalendarDays,
  Copy,
  ExternalLink,
  Loader2,
  MoreHorizontal,
  PencilLine,
  Plus,
  Search,
  SearchX,
  Trash2,
  X,
  Eye,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button, LinkButton } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { EmptyState } from '@/components/workspace/EmptyState';
import { InlineAlert } from '@/components/workspace/InlineAlert';
import { ChordHint, Kbd } from '@/components/workspace/Kbd';
import { PageHeader } from '@/components/workspace/PageHeader';
import { Panel } from '@/components/workspace/Panel';
import { hotkeyAria, useHotkey } from '@/components/workspace/use-hotkey';
import { formatListingDate, pacificToday } from '@/lib/officers/dates';
import type { DashboardListing } from '@/lib/officers/listings';
import { safeExternalUrl, safeImageUrl } from '@/lib/officers/url';
import { cn } from '@/lib/utils';
import { deleteListing, type FormResult } from './actions';
import { ListingForm } from './OfficerForms';

type StatusLabel = 'Published' | 'Draft' | 'Past' | 'Closed';
type Filter = 'All' | StatusLabel;

const statusBadge: Record<StatusLabel, 'ws-accent' | 'ws-neutral'> = {
  Published: 'ws-accent',
  Draft: 'ws-neutral',
  Past: 'ws-neutral',
  Closed: 'ws-neutral',
};

/** Desktop column template, shared by the column header and every row so metadata lines up. */
const columns = {
  event: 'md:grid-cols-[minmax(0,1fr)_9.5rem_minmax(0,11rem)_5.5rem]',
  opportunity: 'md:grid-cols-[minmax(0,1fr)_10.5rem_5.5rem]',
};

export default function ListingBoard({
  kind,
  listings,
  readOnly = false,
  uploadEnabled = false,
}: {
  kind: DashboardListing['kind'];
  listings: DashboardListing[];
  readOnly?: boolean;
  uploadEnabled?: boolean;
}) {
  const searchRef = useRef<HTMLInputElement>(null);
  const createRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const [search, setSearch] = useState('');
  const [feedback, setFeedback] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const notify = (text: string, tone: 'success' | 'error' = 'success') => setFeedback({ tone, text });
  const [filter, setFilter] = useState<Filter>('All');
  const isEvent = kind === 'event';
  const title = isEvent ? 'Events' : 'Opportunities';
  const noun = isEvent ? 'event' : 'opportunity';
  const plural = isEvent ? 'events' : 'opportunities';
  const normalized = search.trim().toLowerCase();
  const today = pacificToday();
  const archivedLabel: StatusLabel = isEvent ? 'Past' : 'Closed';
  const filtered = Boolean(normalized || filter !== 'All');

  const annotated = listings.map((listing) => {
    const finalDate = listing.end_date ?? listing.start_date;
    const status: StatusLabel = !listing.published
      ? 'Draft'
      : finalDate && finalDate < today
        ? archivedLabel
        : 'Published';
    return { listing, status };
  });

  const filterOptions: { label: Filter; count: number }[] = (['All', 'Published', 'Draft', archivedLabel] as const)
    .filter((label) => !readOnly || label !== 'Draft')
    .map((label) => ({
      label,
      count: label === 'All' ? annotated.length : annotated.filter((item) => item.status === label).length,
    }));

  const results = annotated.filter(({ listing, status }) => {
    const matchesSearch =
      !normalized ||
      listing.title.toLowerCase().includes(normalized) ||
      listing.location.toLowerCase().includes(normalized) ||
      listing.description.toLowerCase().includes(normalized);
    return matchesSearch && (filter === 'All' || filter === status);
  });

  useHotkey('f', () => searchRef.current?.focus(), listings.length > 0);
  useHotkey('c', () => createRef.current?.click(), !readOnly);

  function resetFilters() {
    setSearch('');
    setFilter('All');
    searchRef.current?.focus();
  }

  /** Up/Down (and Home/End) move between rows, like a list in a desktop app. */
  function handleListKeyDown(event: React.KeyboardEvent<HTMLUListElement>) {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    const rows = Array.from(listRef.current?.querySelectorAll<HTMLElement>('[data-row-trigger]') ?? []);
    const index = rows.indexOf(document.activeElement as HTMLElement);
    if (index === -1) return;
    event.preventDefault();
    const next =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? rows.length - 1
          : Math.min(rows.length - 1, Math.max(0, index + (event.key === 'ArrowDown' ? 1 : -1)));
    rows[next]?.focus();
  }

  return (
    <div>
      <PageHeader
        title={title}
        count={listings.length}
        countLabel={plural}
        description={
          isEvent
            ? 'Workshops, socials, and speaker events shown on the public RCC calendar.'
            : 'Open roles, fellowships, and programs listed on the public Opportunities page.'
        }
        actions={
          <>
            <LinkButton variant="ws-secondary" size="ws" href={isEvent ? '/events' : '/opportunities'}>
              Public page <ArrowUpRight aria-hidden className="text-ws-icon" />
            </LinkButton>
            {!readOnly && (
              <ListingDialog
                kind={kind}
                uploadEnabled={uploadEnabled}
                onSaved={notify}
                fallbackFocus={searchRef}
                externalTriggerRef={createRef}
                trigger={
                  <Button variant="ws-primary" size="ws" aria-keyshortcuts={hotkeyAria('c')}>
                    <Plus aria-hidden /> New {noun}
                  </Button>
                }
              />
            )}
          </>
        }
      />

      {readOnly && (
        <InlineAlert tone="locked" live={false} title="View-only access" className="mb-4">
          Your Visitor role can browse {plural} but not create, edit, or delete them. Ask a workspace admin to make you
          an Editor.
        </InlineAlert>
      )}

      <div aria-live="polite" aria-atomic="true">
        {feedback && (
          <InlineAlert tone={feedback.tone} live={false} onDismiss={() => setFeedback(null)} className="mb-4">
            {feedback.text}
          </InlineAlert>
        )}
      </div>

      <Panel aria-label={`${title} list`}>
        <div
          hidden={listings.length === 0}
          className="flex flex-col gap-2 border-b border-ws-border bg-ws-subtle p-2 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="relative min-w-0 sm:w-72">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ws-icon sm:left-2.5 sm:size-3.5"
              aria-hidden
            />
            <Input
              ref={searchRef}
              aria-label={`Search ${plural}`}
              aria-keyshortcuts={hotkeyAria('f')}
              placeholder={`Search ${plural}…`}
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Escape' && search) {
                  event.preventDefault();
                  setSearch('');
                }
              }}
              className="h-11 rounded-[var(--ws-radius)] border-ws-input-border bg-ws-surface pr-10 pl-9 sm:pr-24 text-base shadow-none placeholder:text-ws-muted sm:h-9 sm:pl-8 sm:text-[13px] [&::-webkit-search-cancel-button]:hidden"
            />
            {search ? (
              <Button
                type="button"
                size="ws-icon-sm"
                variant="ws-ghost"
                aria-label="Clear search"
                className="absolute top-1/2 right-0 -translate-y-1/2 sm:right-0.5 sm:size-7"
                onClick={() => {
                  setSearch('');
                  searchRef.current?.focus();
                }}
              >
                <X aria-hidden />
              </Button>
            ) : (
              <ChordHint
                letter="f"
                className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 max-sm:hidden"
              />
            )}
          </div>

          <div className="flex items-center justify-between gap-3">
            <div
              className="-mx-0.5 flex items-center gap-0.5 overflow-x-auto px-0.5 py-0.5"
              role="group"
              aria-label="Filter by status"
            >
              {filterOptions.map(({ label, count }) => {
                const active = filter === label;
                return (
                  <Button
                    key={label}
                    type="button"
                    variant="ws-ghost"
                    size="ws-sm"
                    aria-pressed={active}
                    onClick={() => setFilter(label)}
                    className={cn(
                      'shrink-0 gap-1.5 font-medium',
                      active && 'bg-ws-surface text-ws-text shadow-ws-raised ring-1 ring-ws-border hover:bg-ws-surface'
                    )}
                  >
                    {label}
                    <span className="text-xs font-normal tabular-nums text-ws-muted">{count}</span>
                  </Button>
                );
              })}
            </div>
            <span className="shrink-0 pr-1 text-xs tabular-nums text-ws-muted max-sm:hidden" aria-live="polite">
              {filtered ? `${results.length} of ${listings.length}` : `${results.length}`}{' '}
              {results.length === 1 ? 'result' : 'results'}
            </span>
          </div>
        </div>

        {results.length > 0 && (
          <div
            aria-hidden
            className={cn(
              'hidden gap-4 border-b border-ws-border py-2 pr-11 pl-9 text-xs font-medium text-ws-muted md:grid',
              columns[kind]
            )}
          >
            <span>Title</span>
            <span>{isEvent ? 'Date' : 'Deadline'}</span>
            {isEvent && <span>Location</span>}
            <span>Status</span>
          </div>
        )}

        {results.length ? (
          <ul ref={listRef} onKeyDown={handleListKeyDown} className="divide-y divide-ws-border">
            {results.map(({ listing, status }) => (
              <li key={listing.id} className="group/row relative flex items-stretch hover:bg-ws-hover">
                <ListingDialog
                  kind={kind}
                  listing={listing}
                  status={status}
                  readOnly={readOnly}
                  uploadEnabled={uploadEnabled}
                  fallbackFocus={searchRef}
                  onSaved={notify}
                  withMenu
                  trigger={
                    <button
                      type="button"
                      data-row-trigger=""
                      data-focus-inset=""
                      className="min-w-0 flex-1 cursor-pointer py-3 pr-2 pl-4 text-left outline-none md:py-2.5"
                    >
                      <ListingRowContent kind={kind} listing={listing} status={status} />
                    </button>
                  }
                />
              </li>
            ))}
          </ul>
        ) : filtered ? (
          <EmptyState
            icon={SearchX}
            title="No matching listings"
            description={
              normalized
                ? `Nothing matches “${search.trim()}”${filter !== 'All' ? ` in ${filter.toLowerCase()}` : ''}.`
                : `No ${filter.toLowerCase()} ${plural} right now.`
            }
            action={
              <Button type="button" variant="ws-secondary" size="ws" onClick={resetFilters}>
                Clear filters
              </Button>
            }
          />
        ) : (
          <EmptyState
            icon={isEvent ? CalendarDays : BriefcaseBusiness}
            title={`No ${plural} yet`}
            description={
              readOnly
                ? `Editors haven’t added any ${plural}. They’ll appear here once created.`
                : `Create a draft, then publish it when it’s ready to appear on the website.`
            }
            action={
              !readOnly && (
                <Button type="button" variant="ws-primary" size="ws" onClick={() => createRef.current?.click()}>
                  <Plus aria-hidden /> New {noun}
                </Button>
              )
            }
          />
        )}
      </Panel>
      {listings.length > 0 && (
        <p className="mt-3 hidden flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-ws-muted sm:flex">
          {!readOnly && (
            <>
              <ChordHint letter="c" /> new {noun} ·
            </>
          )}
          <ChordHint letter="f" /> search · <Kbd>↑</Kbd> <Kbd>↓</Kbd> move between rows · <Kbd>Home</Kbd> <Kbd>End</Kbd>{' '}
          first / last row · <Kbd>Esc</Kbd> close
        </p>
      )}
    </div>
  );
}

function ListingRowContent({
  kind,
  listing,
  status,
}: {
  kind: DashboardListing['kind'];
  listing: DashboardListing;
  status: StatusLabel;
}) {
  const isEvent = kind === 'event';
  const date = isEvent ? listing.start_date : listing.end_date;
  const dateLabel = date ? formatListingDate(date) : isEvent ? 'No date' : 'No deadline';
  const mobileMeta = [isEvent ? dateLabel : date ? `Due ${dateLabel}` : dateLabel];
  if (isEvent && listing.time_label) mobileMeta.push(listing.time_label);
  if (isEvent && listing.location) mobileMeta.push(listing.location);

  return (
    <span className={cn('grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-0.5', columns[kind])}>
      <span className="flex min-w-0 items-center gap-3">
        <StatusDot status={status} />
        <span className="truncate text-sm font-medium text-ws-text">{listing.title}</span>
        {listing.link && (
          <ExternalLink role="img" aria-label="Has link" className="size-3 shrink-0 text-ws-icon max-md:hidden" />
        )}
      </span>
      <span className="col-start-1 row-start-2 truncate pl-5 text-xs text-ws-muted md:hidden">
        {mobileMeta.join(' · ')}
      </span>
      <span className="truncate text-[13px] text-ws-muted tabular-nums max-md:hidden">
        {dateLabel}
        {isEvent && listing.time_label && <span className="sr-only">, {listing.time_label}</span>}
      </span>
      {isEvent && <span className="truncate text-[13px] text-ws-muted max-md:hidden">{listing.location || '—'}</span>}
      <span className="col-start-2 row-span-2 row-start-1 md:col-auto md:row-auto">
        <Badge variant={statusBadge[status]}>{status}</Badge>
      </span>
    </span>
  );
}

function StatusDot({ status }: { status: StatusLabel }) {
  return (
    <span
      aria-hidden
      className={cn(
        'size-2 shrink-0 rounded-full',
        status === 'Published' && 'bg-ws-accent',
        status === 'Draft' && 'border-[1.5px] border-ws-icon bg-transparent',
        (status === 'Past' || status === 'Closed') && 'bg-ws-border-strong'
      )}
    />
  );
}

function ListingDialog({
  kind,
  listing,
  status,
  trigger,
  onSaved,
  fallbackFocus,
  externalTriggerRef,
  withMenu = false,
  readOnly = false,
  uploadEnabled = false,
}: {
  kind: DashboardListing['kind'];
  listing?: DashboardListing;
  status?: StatusLabel;
  trigger: React.ReactElement;
  onSaved: (message: string, tone?: 'success' | 'error') => void;
  fallbackFocus?: React.RefObject<HTMLInputElement | null>;
  /** receives the trigger element too (the render element's own ref is replaced by the trigger's) */
  externalTriggerRef?: React.RefObject<HTMLButtonElement | null>;
  withMenu?: boolean;
  readOnly?: boolean;
  uploadEnabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [confirmMode, setConfirmMode] = useState<'discard' | 'delete' | null>(null);
  const [deleteError, setDeleteError] = useState('');
  const triggerRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  /** where focus was before a confirmation strip took it, so cancelling hands it back */
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const restoreFocusRef = useRef<HTMLElement | null>(null);
  const pendingMenuAction = useRef<null | (() => void)>(null);
  const menuTriggerRef = useRef<HTMLButtonElement>(null);
  /** set when Delete was chosen from the row menu: cancelling closes the dialog and returns to that menu */
  const deleteOnlyRef = useRef(false);
  /** overrides where focus lands when the dialog closes */
  const closeFocusRef = useRef<HTMLElement | null>(null);

  const [, deleteAction, deleting] = useActionState(
    async (previous: FormResult, form: FormData) => {
      setDeleteError('');
      const result = await deleteListing(previous, form);
      if (result.success) {
        closeNow();
        onSaved(result.message);
      } else {
        setDeleteError(result.message);
      }
      return result;
    },
    { message: '' }
  );

  const busy = saving || deleting;

  // move focus into a confirmation strip as soon as it appears, so keyboard users land on the decision
  useEffect(() => {
    if (!open) return;
    if (confirmMode) {
      requestAnimationFrame(() => confirmRef.current?.focus());
      return;
    }
    // the strip just closed via "Keep editing" / "Cancel" / Escape: hand focus back after the commit
    const target = restoreFocusRef.current;
    restoreFocusRef.current = null;
    if (target?.isConnected) target.focus();
  }, [open, confirmMode]);

  function showConfirm(mode: 'discard' | 'delete') {
    const active = document.activeElement;
    returnFocusRef.current = active instanceof HTMLElement && active !== document.body ? active : null;
    setDeleteError('');
    setConfirmMode(mode);
  }

  /** "Keep editing" / "Cancel": close the strip and put focus back where it was */
  function dismissConfirm() {
    if (deleteOnlyRef.current) {
      // opened straight into "Delete?" from the row menu: cancelling backs out of the whole dialog
      closeFocusRef.current = menuTriggerRef.current;
      closeNow();
      return;
    }
    setConfirmMode(null);
    setDeleteError('');
    restoreFocusRef.current = returnFocusRef.current;
    returnFocusRef.current = null;
  }

  function closeNow() {
    deleteOnlyRef.current = false;
    setConfirmMode(null);
    setDeleteError('');
    setDirty(false);
    setOpen(false);
  }

  function requestClose(reason?: string) {
    if (busy) return;
    // Escape while a confirmation strip is showing backs out of it ("Keep editing" / "Cancel")
    if (confirmMode && reason === 'escape-key') {
      dismissConfirm();
      return;
    }
    if (confirmMode === 'discard') return; // the prompt is already asking
    if (!readOnly && dirty) {
      showConfirm('discard');
      return;
    }
    closeNow();
  }

  function openWith(mode: 'delete' | null) {
    deleteOnlyRef.current = mode === 'delete';
    closeFocusRef.current = null;
    setConfirmMode(mode);
    setDeleteError('');
    setDirty(false);
    setOpen(true);
  }

  async function copyLink() {
    if (!listing?.link) return;
    try {
      await navigator.clipboard.writeText(listing.link);
      onSaved(`${kind === 'event' ? 'RSVP' : 'Application'} link copied.`);
    } catch {
      onSaved('Could not copy the link. Open the listing to copy it manually.', 'error');
    }
  }

  const noun = kind === 'event' ? 'event' : 'opportunity';
  const publicHref = kind === 'event' ? '/events' : '/opportunities';

  return (
    <Dialog
      open={open}
      onOpenChange={(value, details) => {
        if (value) {
          openWith(null);
          return;
        }
        requestClose(details.reason);
      }}
    >
      <DialogTrigger
        ref={(node: HTMLButtonElement | null) => {
          triggerRef.current = node;
          if (externalTriggerRef) externalTriggerRef.current = node;
        }}
        render={trigger}
      />
      {withMenu && listing && (
        <div className="flex shrink-0 items-center pr-2">
          <DropdownMenu
            onOpenChangeComplete={(menuOpen) => {
              // run the chosen action only after the menu has closed and handed focus back
              if (!menuOpen && pendingMenuAction.current) {
                const action = pendingMenuAction.current;
                pendingMenuAction.current = null;
                action();
              }
            }}
          >
            <DropdownMenuTrigger
              ref={menuTriggerRef}
              render={
                <Button
                  type="button"
                  variant="ws-ghost"
                  size="ws-icon-sm"
                  aria-label={`More actions for ${listing.title}`}
                  className="text-ws-icon"
                />
              }
            >
              <MoreHorizontal aria-hidden />
            </DropdownMenuTrigger>
            <DropdownMenuContent data-workspace="" align="end" className="w-52 p-1 shadow-ws-overlay">
              <DropdownMenuItem
                className="min-h-11 text-[13px] sm:min-h-8"
                onClick={() => (pendingMenuAction.current = () => openWith(null))}
              >
                {readOnly ? <Eye aria-hidden /> : <PencilLine aria-hidden />}
                {readOnly ? 'View details' : `Edit ${noun}`}
              </DropdownMenuItem>
              {status === 'Published' && (
                <DropdownMenuItem
                  className="min-h-11 text-[13px] sm:min-h-8"
                  render={<a href={publicHref} target="_blank" rel="noopener noreferrer" />}
                >
                  <ArrowUpRight aria-hidden />
                  View on website
                  <span className="sr-only">(opens in a new tab)</span>
                </DropdownMenuItem>
              )}
              {listing.link && (
                <DropdownMenuItem className="min-h-11 text-[13px] sm:min-h-8" onClick={copyLink}>
                  <Copy aria-hidden />
                  Copy {kind === 'event' ? 'RSVP' : 'application'} link
                </DropdownMenuItem>
              )}
              {!readOnly && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    variant="destructive"
                    className="min-h-11 text-[13px] sm:min-h-8"
                    onClick={() => (pendingMenuAction.current = () => openWith('delete'))}
                  >
                    <Trash2 aria-hidden />
                    Delete {noun}…
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      )}
      <DialogContent
        data-workspace=""
        showCloseButton={!busy}
        finalFocus={() => {
          const override = closeFocusRef.current;
          closeFocusRef.current = null;
          if (override?.isConnected) return override;
          return triggerRef.current?.isConnected ? triggerRef.current : (fallbackFocus?.current ?? true);
        }}
        className="max-h-[min(44rem,calc(100dvh-2rem))] grid-rows-[auto_auto_minmax(0,1fr)] gap-0 overflow-hidden rounded-[var(--ws-radius-lg)] p-0 shadow-ws-overlay ring-ws-border sm:max-w-xl"
      >
        <DialogHeader className="gap-1 border-b border-ws-border px-5 py-4 pr-14">
          <div className="flex flex-wrap items-center gap-2">
            <DialogTitle className="text-base font-semibold text-ws-text">
              {readOnly ? 'View' : listing ? 'Edit' : 'New'} {noun}
            </DialogTitle>
            {readOnly ? (
              <Badge variant="ws-neutral">Read-only</Badge>
            ) : (
              <>
                {status && <Badge variant={statusBadge[status]}>{status}</Badge>}
                {/* new listings say "Not saved yet" in the footer instead */}
                {listing && dirty && <Badge variant="ws-warning">Unsaved</Badge>}
              </>
            )}
          </div>
          <DialogDescription className="truncate text-[13px] text-ws-muted">
            {listing?.title ?? 'Save it as a draft, or publish it to the RCC website.'}
          </DialogDescription>
        </DialogHeader>
        {readOnly && listing ? (
          <>
            <div />
            <ListingDetails kind={kind} listing={listing} />
          </>
        ) : (
          <>
            {confirmMode === 'discard' ? (
              <div
                role="alertdialog"
                aria-label="Discard changes"
                className="flex flex-wrap items-center justify-between gap-3 border-b border-ws-warning-border bg-ws-warning-subtle px-5 py-3"
              >
                <span className="text-[13px] font-medium text-ws-text">Discard your unsaved changes?</span>
                <div className="flex items-center gap-2">
                  <Button ref={confirmRef} type="button" variant="ws-secondary" size="ws-sm" onClick={dismissConfirm}>
                    Keep editing
                  </Button>
                  <Button type="button" variant="ws-danger" size="ws-sm" onClick={closeNow}>
                    Discard
                  </Button>
                </div>
              </div>
            ) : confirmMode === 'delete' && listing ? (
              <div
                role="alertdialog"
                aria-label={`Delete ${noun}`}
                className="grid gap-2 border-b border-ws-danger-border bg-ws-danger-subtle px-5 py-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span className="text-[13px] font-medium text-ws-text">
                    Delete this {noun}? This can’t be undone.
                  </span>
                  <form action={deleteAction} aria-busy={deleting} className="flex items-center gap-2">
                    <input type="hidden" name="id" value={listing.id} />
                    <input type="hidden" name="kind" value={kind} />
                    <Button
                      ref={confirmRef}
                      type="button"
                      variant="ws-secondary"
                      size="ws-sm"
                      disabled={deleting}
                      onClick={dismissConfirm}
                    >
                      Cancel
                    </Button>
                    <Button type="submit" variant="ws-danger" size="ws-sm" disabled={deleting}>
                      {deleting && <Loader2 aria-hidden className="motion-safe:animate-spin" />}
                      {deleting ? 'Deleting…' : `Delete ${noun}`}
                    </Button>
                  </form>
                </div>
                {deleteError && (
                  <InlineAlert tone="error" size="sm">
                    {deleteError}
                  </InlineAlert>
                )}
              </div>
            ) : (
              <div />
            )}
            <ListingForm
              kind={kind}
              listing={listing}
              onPendingChange={setSaving}
              locked={confirmMode !== null || deleting}
              uploadEnabled={uploadEnabled}
              onCancel={() => requestClose()}
              onRequestDelete={listing ? () => showConfirm('delete') : undefined}
              onEdited={() => {
                setDirty(true);
                if (confirmMode === 'discard') {
                  setConfirmMode(null);
                  returnFocusRef.current = null;
                }
              }}
              onSaved={(message) => {
                closeNow();
                onSaved(message);
              }}
            />
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function ListingDetails({ kind, listing }: { kind: DashboardListing['kind']; listing: DashboardListing }) {
  const rows: { label: string; value: React.ReactNode }[] = [];
  if (listing.start_date) rows.push({ label: 'Start date', value: formatListingDate(listing.start_date) });
  if (listing.end_date)
    rows.push({
      label: kind === 'event' ? 'End date' : 'Application deadline',
      value: formatListingDate(listing.end_date),
    });
  if (kind === 'event' && listing.time_label) rows.push({ label: 'Time (Pacific)', value: listing.time_label });
  if (kind === 'event' && listing.location) rows.push({ label: 'Location', value: listing.location });
  if (listing.link) {
    const href = safeExternalUrl(listing.link);
    rows.push({
      label: kind === 'event' ? 'RSVP link' : 'Application link',
      value: href ? (
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className="break-all text-ws-accent underline underline-offset-2 hover:text-ws-accent-hover"
        >
          {listing.link}
          <span className="sr-only"> (opens in a new tab)</span>
        </a>
      ) : (
        <span className="break-all">{listing.link}</span>
      ),
    });
  }
  const imageSrc = safeImageUrl(listing.image_url);

  return (
    <div className="grid content-start gap-4 overflow-y-auto px-5 py-4">
      {imageSrc && (
        /* eslint-disable-next-line @next/next/no-img-element */
        <img
          src={imageSrc}
          alt=""
          referrerPolicy="no-referrer"
          className="h-36 w-full rounded-[var(--ws-radius)] border border-ws-border object-cover"
        />
      )}
      {listing.description ? (
        <p className="text-sm leading-6 whitespace-pre-wrap text-ws-text">{listing.description}</p>
      ) : (
        <p className="text-[13px] text-ws-muted">No description.</p>
      )}
      {rows.length > 0 && (
        <dl className="divide-y divide-ws-border rounded-[var(--ws-radius)] border border-ws-border">
          {rows.map((row) => (
            <div key={row.label} className="grid gap-0.5 px-3 py-2.5 sm:grid-cols-[10rem_minmax(0,1fr)] sm:gap-3">
              <dt className="text-xs font-medium text-ws-muted sm:text-[13px]">{row.label}</dt>
              <dd className="text-[13px] text-ws-text">{row.value}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}
