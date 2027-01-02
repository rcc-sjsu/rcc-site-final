'use client';

import { siteHref } from '@/lib/officers/dashboard-url';
import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import type { ColumnDef, FilterFn } from '@tanstack/react-table';
import {
  ArrowUpRight,
  BriefcaseBusiness,
  CalendarDays,
  Copy,
  ExternalLink,
  Maximize2,
  MoreHorizontal,
  PencilLine,
  Plus,
  Search,
  SearchX,
  Trash2,
  X,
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
import { Input } from '@/components/ui/input';
import { toast } from '@/components/ui/sonner';
import { ConfirmDialog } from '@/components/workspace/ConfirmDialog';
import { DataTable, DataTableColumnHeader, DataTableViewOptions } from '@/components/workspace/data-table';
import { EmptyState } from '@/components/workspace/EmptyState';
import { ChordHint, Kbd } from '@/components/workspace/Kbd';
import { PageHeader } from '@/components/workspace/PageHeader';
import { Panel } from '@/components/workspace/Panel';
import { promiseToast } from '@/components/workspace/promise-toast';
import { hotkeyAria, useHotkey } from '@/components/workspace/use-hotkey';
import { formatListingDate, pacificToday } from '@/lib/officers/dates';
import type { DashboardListing } from '@/lib/officers/listings';
import { cn } from '@/lib/utils';
import { deleteListing } from './actions';
import ListingDialog from './ListingDialog';
import { setListingOpenMode, useListingOpenMode } from './listing-open-mode';
import { listingHref, listingStatus, statusBadge, type StatusLabel } from './listing-status';

type Filter = 'All' | StatusLabel;
type Item = { listing: DashboardListing; status: StatusLabel };

const STATUS_ORDER: Record<StatusLabel, number> = { Published: 0, Draft: 1, Past: 2, Closed: 2 };

function matches({ listing }: Item, query: string) {
  const needle = query.trim().toLowerCase();
  return (
    !needle ||
    [listing.title, listing.location, listing.description].some((text) => text.toLowerCase().includes(needle))
  );
}

const matchesSearch: FilterFn<Item> = (row, _columnId, query: string) => matches(row.original, query);

/** dates sort as text (YYYY-MM-DD); listings without one go last either way */
function byDate(key: 'start_date' | 'end_date') {
  return (a: { original: Item }, b: { original: Item }) => {
    const x = a.original.listing[key];
    const y = b.original.listing[key];
    if (x === y) return 0;
    if (!x) return 1;
    if (!y) return -1;
    return x < y ? -1 : 1;
  };
}

export default function ListingBoard({
  kind,
  listings,
  uploadEnabled = false,
}: {
  kind: DashboardListing['kind'];
  listings: DashboardListing[];
  uploadEnabled?: boolean;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const openMode = useListingOpenMode();
  // the dialog: which listing (null = a new one), and a session number that restarts the editor on each opening
  const [peek, setPeek] = useState<{ id: number | null; session: number } | null>(() => {
    const requested = Number(searchParams.get('open'));
    return Number.isInteger(requested) && requested > 0 && listings.some((listing) => listing.id === requested)
      ? { id: requested, session: 1 }
      : null;
  });
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLTableSectionElement>(null);
  const [search, setSearch] = useState('');
  const [deleting, setDeleting] = useState<DashboardListing | null>(null);
  const [deletePending, setDeletePending] = useState(false);
  const [filter, setFilter] = useState<Filter>('All');
  const isEvent = kind === 'event';
  const title = isEvent ? 'Events' : 'Opportunities';
  const noun = isEvent ? 'event' : 'opportunity';
  const plural = isEvent ? 'events' : 'opportunities';
  const normalized = search.trim().toLowerCase();
  const today = pacificToday();
  const archivedLabel: StatusLabel = isEvent ? 'Past' : 'Closed';
  const filtered = Boolean(normalized || filter !== 'All');

  const annotated: Item[] = listings.map((listing) => ({ listing, status: listingStatus(listing, today) }));
  const filterOptions: { label: Filter; count: number }[] = (['All', 'Published', 'Draft', archivedLabel] as const).map(
    (label) => ({
      label,
      count: label === 'All' ? annotated.length : annotated.filter((item) => item.status === label).length,
    })
  );
  const inFilter = filter === 'All' ? annotated : annotated.filter((item) => item.status === filter);
  const resultCount = inFilter.filter((item) => matches(item, search)).length;

  useHotkey('f', () => searchRef.current?.focus(), listings.length > 0);
  useHotkey('c', () => openListing(null));

  // "Open in a dialog" from a listing page lands here with ?open=<id>: drop it once the dialog is showing
  useEffect(() => {
    if (!searchParams.has('open')) return;
    const url = new URL(window.location.href);
    url.searchParams.delete('open');
    window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
  }, [searchParams]);

  /** opens a listing (null: a new one) the way this browser last chose: dialog or full page */
  function openListing(id: number | null) {
    if (openMode === 'page') router.push(listingHref(kind, id ?? 'new'));
    else setPeek((current) => ({ id, session: (current?.session ?? 0) + 1 }));
  }

  /** plain clicks on a row or New follow the open mode; ⌘/Ctrl/middle clicks keep opening the page in a new tab */
  function handleOpenClick(event: React.MouseEvent, id: number | null) {
    if (openMode === 'page' || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0)
      return;
    event.preventDefault();
    openListing(id);
  }

  async function confirmDelete() {
    if (!deleting) return;
    const data = new FormData();
    data.set('id', String(deleting.id));
    data.set('kind', kind);
    setDeletePending(true);
    const outcome = await promiseToast(deleteListing({ message: '' }, data), { loading: `Deleting ${noun}…` });
    setDeletePending(false);
    if (outcome.success) {
      setDeleting(null);
      searchRef.current?.focus();
    }
  }

  function resetFilters() {
    setSearch('');
    setFilter('All');
    searchRef.current?.focus();
  }

  /** Up/Down (and Home/End) move between rows, like a list in a desktop app. */
  function handleListKeyDown(event: React.KeyboardEvent<HTMLTableSectionElement>) {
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

  const columns = useMemo<ColumnDef<Item>[]>(() => {
    const dateKey = isEvent ? 'start_date' : 'end_date';
    return [
      {
        id: 'title',
        accessorFn: (item) => item.listing.title.toLowerCase(),
        header: ({ column }) => <DataTableColumnHeader column={column} title="Title" />,
        enableHiding: false,
        meta: { headClassName: 'pl-4', cellClassName: 'py-2.5 pl-4 max-md:py-3' },
        cell: ({ row }) => <TitleCell kind={kind} item={row.original} onOpenClick={handleOpenClick} />,
      },
      {
        id: 'date',
        accessorFn: (item) => item.listing[dateKey] ?? '',
        sortingFn: byDate(dateKey),
        sortUndefined: 'last',
        header: ({ column }) => <DataTableColumnHeader column={column} title={isEvent ? 'Date' : 'Deadline'} />,
        meta: {
          label: isEvent ? 'Date' : 'Deadline',
          headClassName: cn('max-md:hidden', isEvent ? 'w-36' : 'w-40'),
          cellClassName: 'truncate text-[13px] text-ws-muted tabular-nums max-md:hidden',
        },
        cell: ({ row }) => {
          const date = row.original.listing[dateKey];
          return date ? formatListingDate(date) : isEvent ? 'No date' : 'No deadline';
        },
      },
      ...(isEvent
        ? ([
            {
              id: 'time',
              accessorFn: (item) => item.listing.time_label,
              enableSorting: false,
              header: 'Time',
              meta: {
                label: 'Time',
                headClassName: 'w-32 max-lg:hidden',
                cellClassName: 'truncate text-[13px] text-ws-muted tabular-nums max-lg:hidden',
              },
              cell: ({ row }) => row.original.listing.time_label || '—',
            },
            {
              id: 'location',
              accessorFn: (item) => item.listing.location.toLowerCase(),
              header: ({ column }) => <DataTableColumnHeader column={column} title="Location" />,
              meta: {
                label: 'Location',
                headClassName: 'w-44 max-md:hidden',
                cellClassName: 'truncate text-[13px] text-ws-muted max-md:hidden',
              },
              cell: ({ row }) => row.original.listing.location || '—',
            },
          ] satisfies ColumnDef<Item>[])
        : []),
      {
        id: 'status',
        accessorFn: (item) => STATUS_ORDER[item.status],
        header: ({ column }) => <DataTableColumnHeader column={column} title="Status" />,
        meta: { label: 'Status', headClassName: 'w-28' },
        cell: ({ row }) => <Badge variant={statusBadge[row.original.status]}>{row.original.status}</Badge>,
      },
      {
        id: 'actions',
        enableSorting: false,
        enableHiding: false,
        header: () => <span className="sr-only">Actions</span>,
        meta: { headClassName: 'w-12', cellClassName: 'relative pr-2 text-right' },
        cell: ({ row }) => (
          <ListingRowMenu
            kind={kind}
            listing={row.original.listing}
            status={row.original.status}
            onOpen={() => setPeek((current) => ({ id: row.original.listing.id, session: (current?.session ?? 0) + 1 }))}
            onDelete={() => setDeleting(row.original.listing)}
          />
        ),
      },
    ];
    // handleOpenClick reads the current open mode
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, isEvent, openMode]);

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
            <LinkButton variant="ws-secondary" size="ws" href={siteHref(isEvent ? '/events' : '/opportunities')}>
              Public page <ArrowUpRight aria-hidden className="text-ws-icon" />
            </LinkButton>
            <LinkButton
              variant="ws-primary"
              size="ws"
              href={listingHref(kind, 'new')}
              onClick={(event) => handleOpenClick(event, null)}
              aria-keyshortcuts={hotkeyAria('c')}
            >
              <Plus aria-hidden /> New {noun}
            </LinkButton>
          </>
        }
      />

      <Panel aria-label={`${title} list`}>
        {listings.length === 0 ? (
          <EmptyState
            icon={isEvent ? CalendarDays : BriefcaseBusiness}
            title={`No ${plural} yet`}
            description="Create a draft, then publish it when it’s ready to appear on the website."
            action={
              <LinkButton
                variant="ws-primary"
                size="ws"
                href={listingHref(kind, 'new')}
                onClick={(event) => handleOpenClick(event, null)}
              >
                <Plus aria-hidden /> New {noun}
              </LinkButton>
            }
          />
        ) : (
          <DataTable
            aria-label={title}
            className="table-fixed"
            columns={columns}
            data={inFilter}
            getRowId={(item) => String(item.listing.id)}
            globalFilter={search}
            globalFilterFn={matchesSearch}
            rowClassName={() => 'relative'}
            bodyProps={{ ref: listRef, onKeyDown: handleListKeyDown }}
            toolbar={(table) => (
              <div className="flex flex-col gap-2 border-b border-ws-border bg-ws-subtle p-2 sm:flex-row sm:items-center sm:justify-between">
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
                      // ↓ from the search box goes to the first result, where ↑ ↓ Home End take over
                      if (event.key === 'ArrowDown') {
                        const first = listRef.current?.querySelector<HTMLElement>('[data-row-trigger]');
                        if (first) {
                          event.preventDefault();
                          first.focus();
                        }
                      }
                    }}
                    className="h-11 rounded-[var(--ws-radius)] border-ws-input-border bg-ws-surface pr-10 pl-9 text-base shadow-none placeholder:text-ws-muted sm:h-9 sm:pr-24 sm:pl-8 sm:text-[13px] [&::-webkit-search-cancel-button]:hidden"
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

                <div className="flex items-center justify-between gap-2">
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
                            active &&
                              'bg-ws-surface text-ws-text shadow-ws-raised ring-1 ring-ws-border hover:bg-ws-surface'
                          )}
                        >
                          {label}
                          <span className="text-xs font-normal tabular-nums text-ws-muted">{count}</span>
                        </Button>
                      );
                    })}
                  </div>
                  <DataTableViewOptions table={table} />
                </div>
              </div>
            )}
            empty={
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
            }
          />
        )}
        <p className="sr-only" aria-live="polite">
          {filtered ? `${resultCount} of ${listings.length} ${plural}` : ''}
        </p>
      </Panel>
      {listings.length > 0 && (
        <p className="mt-3 hidden flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-ws-muted sm:flex">
          <ChordHint letter="c" /> new {noun} · <ChordHint letter="f" /> search · <Kbd>↑</Kbd> <Kbd>↓</Kbd> move between
          rows · <Kbd>Enter</Kbd> open · click a column heading to sort
        </p>
      )}
      <ListingDialog
        kind={kind}
        session={peek?.session ?? null}
        listing={peek?.id ? (listings.find((listing) => listing.id === peek.id) ?? null) : null}
        uploadEnabled={uploadEnabled}
        onClose={() => setPeek(null)}
        onCreated={(id) => setPeek((current) => (current ? { ...current, id } : current))}
      />
      <ConfirmDialog
        open={deleting !== null}
        title={`Delete this ${noun}?`}
        description={`“${deleting?.title ?? ''}” will be removed from the dashboard and the website. This can’t be undone.`}
        cancelLabel="Cancel"
        confirmLabel={deletePending ? 'Deleting…' : `Delete ${noun}`}
        pending={deletePending}
        onCancel={() => setDeleting(null)}
        onConfirm={() => void confirmDelete()}
      />
    </div>
  );
}

/** The title, as a link stretched over the whole row, so any click on the row opens the listing. */
function TitleCell({
  kind,
  item: { listing },
  onOpenClick,
}: {
  kind: DashboardListing['kind'];
  item: Item;
  onOpenClick: (event: React.MouseEvent, id: number) => void;
}) {
  const isEvent = kind === 'event';
  const date = isEvent ? listing.start_date : listing.end_date;
  const dateLabel = date ? formatListingDate(date) : isEvent ? 'No date' : 'No deadline';
  const mobileMeta = [isEvent ? dateLabel : date ? `Due ${dateLabel}` : dateLabel];
  if (isEvent && listing.time_label) mobileMeta.push(listing.time_label);
  if (isEvent && listing.location) mobileMeta.push(listing.location);

  return (
    <>
      <Link
        href={listingHref(kind, listing.id)}
        onClick={(event) => onOpenClick(event, listing.id)}
        data-row-trigger=""
        className="flex min-w-0 items-center gap-2 outline-none after:absolute after:inset-0 focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-ws-focus"
      >
        <span className="truncate text-sm font-medium text-ws-text">{listing.title}</span>
        {listing.link && (
          <ExternalLink role="img" aria-label="Has link" className="size-3 shrink-0 text-ws-icon max-md:hidden" />
        )}
      </Link>
      <span className="block truncate text-xs text-ws-muted md:hidden">{mobileMeta.join(' · ')}</span>
    </>
  );
}

function ListingRowMenu({
  kind,
  listing,
  status,
  onOpen,
  onDelete,
}: {
  kind: DashboardListing['kind'];
  listing: DashboardListing;
  status: StatusLabel;
  /** opens this listing in the dialog */
  onOpen: () => void;
  onDelete: () => void;
}) {
  const noun = kind === 'event' ? 'event' : 'opportunity';
  const pendingAction = useRef<null | (() => void)>(null);

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(listing.link);
      toast.success(`${kind === 'event' ? 'RSVP' : 'Application'} link copied.`);
    } catch {
      toast.error('Could not copy the link. Open the listing to copy it.');
    }
  }

  return (
    <div className="flex justify-end">
      <DropdownMenu
        onOpenChangeComplete={(open) => {
          const action = pendingAction.current;
          pendingAction.current = null;
          if (!open && action) action();
        }}
      >
        <DropdownMenuTrigger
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
            onClick={() => {
              setListingOpenMode('dialog');
              // open once the menu has closed and handed focus back, so the dialog can return it to the row
              pendingAction.current = onOpen;
            }}
          >
            <PencilLine aria-hidden />
            Open in a dialog
          </DropdownMenuItem>
          <DropdownMenuItem
            className="min-h-11 text-[13px] sm:min-h-8"
            render={<Link href={listingHref(kind, listing.id)} onClick={() => setListingOpenMode('page')} />}
          >
            <Maximize2 aria-hidden />
            Open as a full page
          </DropdownMenuItem>
          {status === 'Published' && (
            <DropdownMenuItem
              className="min-h-11 text-[13px] sm:min-h-8"
              render={
                <a
                  href={siteHref(kind === 'event' ? '/events' : '/opportunities')}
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
          {listing.link && (
            <DropdownMenuItem className="min-h-11 text-[13px] sm:min-h-8" onClick={copyLink}>
              <Copy aria-hidden />
              Copy {kind === 'event' ? 'RSVP' : 'application'} link
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem
            variant="destructive"
            className="min-h-11 text-[13px] sm:min-h-8"
            onClick={() => (pendingAction.current = onDelete)}
          >
            <Trash2 aria-hidden />
            Delete {noun}…
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
