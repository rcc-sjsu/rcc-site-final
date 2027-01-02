'use client';

import { dashboardPath, siteHref } from '@/lib/officers/dashboard-url';
import { useActionState, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import type { ColumnDef, FilterFn } from '@tanstack/react-table';
import {
  ArrowUpRight,
  IdCard,
  Loader2,
  MoreHorizontal,
  PencilLine,
  Plus,
  Search,
  SearchX,
  Trash2,
  X,
} from 'lucide-react';
import { FaLinkedin } from 'react-icons/fa';
import { Button, buttonVariants, LinkButton } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { toast } from '@/components/ui/sonner';
import { DataTable, DataTableColumnHeader, DataTableViewOptions } from '@/components/workspace/data-table';
import { EmptyState } from '@/components/workspace/EmptyState';
import { InlineAlert } from '@/components/workspace/InlineAlert';
import { ChordHint, Kbd } from '@/components/workspace/Kbd';
import { PageHeader } from '@/components/workspace/PageHeader';
import { Panel } from '@/components/workspace/Panel';
import { hotkeyAria, useHotkey } from '@/components/workspace/use-hotkey';
import type { AmbassadorTeam, OfficerAmbassador } from '@/lib/officers/ambassadors';
import type { FormResult } from '@/lib/officers/form-actions';
import { cn } from '@/lib/utils';
import { deleteAmbassador } from './ambassador-actions';
import { AmbassadorDialog, type SemesterOption } from './AmbassadorForm';

const semesterHref = (semester: string) => dashboardPath(`?view=ambassadors&semester=${semester}`);

function initials(name: string) {
  const words = name.trim().split(/\s+/).filter(Boolean);
  return (words.length > 1 ? words[0][0] + words[words.length - 1][0] : (words[0]?.slice(0, 2) ?? '?')).toUpperCase();
}

function matches(ambassador: OfficerAmbassador, query: string) {
  const needle = query.trim().toLowerCase();
  return (
    !needle ||
    [ambassador.fullName, ambassador.role, ambassador.teamName, ambassador.email].some((text) =>
      text.toLowerCase().includes(needle)
    )
  );
}

const matchesSearch: FilterFn<OfficerAmbassador> = (row, _columnId, query: string) => matches(row.original, query);

export default function AmbassadorBoard({
  semester,
  semesters,
  limit,
  teams,
  ambassadors,
  canRenameStudents = false,
  uploadEnabled = false,
  loadError,
}: {
  semester: string;
  semesters: SemesterOption[];
  limit: number;
  teams: AmbassadorTeam[];
  ambassadors: OfficerAmbassador[];
  /** admins may rename a student's shared record from the edit dialog */
  canRenameStudents?: boolean;
  uploadEnabled?: boolean;
  /** setup problem (e.g. migration 11 not applied): shown in place of the list */
  loadError?: string;
}) {
  const createRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  // the target outlives `dialogOpen` so the dialog keeps its content while it animates closed
  const [editing, setEditing] = useState<OfficerAmbassador | 'new'>('new');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [dialogKey, setDialogKey] = useState(0);
  const [removing, setRemoving] = useState<OfficerAmbassador | null>(null);
  const [search, setSearch] = useState('');
  const [team, setTeam] = useState<number | 'all'>('all');
  const current = semesters.find((option) => option.value === semester);
  const label = current?.label ?? semester;
  const upcoming = Boolean(current?.upcoming);
  const canCreate = !loadError && teams.length > 0;
  const switcherRef = useRef<HTMLUListElement>(null);
  const [announcement, setAnnouncement] = useState('');
  const previousSemester = useRef(semester);

  // switching semesters keeps this board mounted (only the roster is keyed): keep the selected link in view,
  // and announce what changed
  useEffect(() => {
    if (previousSemester.current === semester) return;
    previousSemester.current = semester;
    switcherRef.current
      ?.querySelector<HTMLElement>('[aria-current="page"]')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    setAnnouncement(
      loadError
        ? `${label}: ambassadors aren’t available.`
        : `${label}: ${ambassadors.length} ${ambassadors.length === 1 ? 'ambassador' : 'ambassadors'}.`
    );
  }, [semester, label, ambassadors.length, loadError]);

  function rememberFocus() {
    const active = document.activeElement;
    returnFocusRef.current = active instanceof HTMLElement && active !== document.body ? active : null;
  }
  const returnFocus = () =>
    returnFocusRef.current?.isConnected ? returnFocusRef.current : (createRef.current ?? null);

  function openDialog(target: OfficerAmbassador | 'new') {
    rememberFocus();
    setEditing(target);
    setDialogKey((key) => key + 1); // fresh form state every time
    setDialogOpen(true);
  }
  const openNew = () => openDialog('new');

  useHotkey('c', () => createRef.current?.click(), canCreate);
  useHotkey('f', () => searchRef.current?.focus(), ambassadors.length > 0);

  /** After a removal: the next row's actions, else the previous row's, else New ambassador. */
  function neighbourAction(removed: OfficerAmbassador): HTMLElement | null {
    const rows = Array.from(document.querySelectorAll<HTMLElement>('[data-ambassador-actions]'));
    const key = `${removed.student}-${removed.team}`;
    const index = rows.findIndex((row) => row.dataset.ambassadorActions === key);
    const others = rows.filter((row) => row.dataset.ambassadorActions !== key && row.isConnected);
    if (index === -1) return others[0] ?? createRef.current;
    const after = rows.slice(index + 1).find((row) => row.dataset.ambassadorActions !== key);
    const before = rows
      .slice(0, index)
      .reverse()
      .find((row) => row.dataset.ambassadorActions !== key);
    return after ?? before ?? createRef.current;
  }

  // team filter: the teams that have someone this semester (including one missing from the teams list)
  const teamOptions = [
    ...teams.map((option) => ({ id: option.id, name: option.name })),
    ...ambassadors
      .filter((ambassador) => !teams.some((option) => option.id === ambassador.team))
      .map((ambassador) => ({ id: ambassador.team, name: ambassador.teamName })),
  ]
    .filter((option, index, all) => all.findIndex((other) => other.id === option.id) === index)
    .map((option) => ({ ...option, count: ambassadors.filter((ambassador) => ambassador.team === option.id).length }))
    .filter((option) => option.count > 0);
  const inTeam = team === 'all' ? ambassadors : ambassadors.filter((ambassador) => ambassador.team === team);
  const filtered = Boolean(search.trim() || team !== 'all');

  const columns = useMemo<ColumnDef<OfficerAmbassador>[]>(
    () => [
      {
        id: 'name',
        accessorFn: (ambassador) => ambassador.fullName.toLowerCase(),
        header: ({ column }) => <DataTableColumnHeader column={column} title="Name" />,
        enableHiding: false,
        meta: { headClassName: 'pl-4 sm:pl-5', cellClassName: 'py-2 pl-4 sm:pl-5' },
        cell: ({ row: { original: ambassador } }) => (
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-rcc-violet text-xs font-semibold text-white">
              {ambassador.headshotUrl ? (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={ambassador.headshotUrl}
                  alt=""
                  referrerPolicy="no-referrer"
                  className="size-full object-cover object-top"
                />
              ) : (
                <span aria-hidden>{initials(ambassador.fullName)}</span>
              )}
            </span>
            <span className="grid min-w-0">
              <span className="truncate text-sm font-medium text-ws-text">{ambassador.fullName}</span>
              <span className="truncate text-xs text-ws-muted md:hidden">
                {ambassador.role} · {ambassador.teamName}
              </span>
            </span>
          </div>
        ),
      },
      {
        id: 'team',
        accessorFn: (ambassador) => ambassador.teamName.toLowerCase(),
        header: ({ column }) => <DataTableColumnHeader column={column} title="Team" />,
        meta: {
          label: 'Team',
          headClassName: 'w-[24%] max-md:hidden',
          cellClassName: 'truncate text-[13px] text-ws-text max-md:hidden',
        },
        cell: ({ row }) => row.original.teamName,
      },
      {
        id: 'role',
        accessorFn: (ambassador) => ambassador.role.toLowerCase(),
        header: ({ column }) => <DataTableColumnHeader column={column} title="Role" />,
        meta: {
          label: 'Role',
          headClassName: 'w-[26%] max-md:hidden',
          cellClassName: 'truncate text-[13px] text-ws-muted max-md:hidden',
        },
        cell: ({ row }) => row.original.role,
      },
      {
        id: 'actions',
        enableSorting: false,
        enableHiding: false,
        header: () => <span className="sr-only">LinkedIn and actions</span>,
        meta: { headClassName: 'w-28 pr-2 sm:w-24 sm:pr-5', cellClassName: 'pr-2 sm:pr-5' },
        cell: ({ row: { original: ambassador } }) => (
          <AmbassadorActions
            ambassador={ambassador}
            onEdit={() => openDialog(ambassador)}
            onRemove={() => {
              rememberFocus();
              setRemoving(ambassador);
            }}
          />
        ),
      },
    ],
    // openDialog and rememberFocus only touch state setters and refs
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  return (
    <div>
      <PageHeader
        title="Ambassadors"
        count={loadError ? undefined : ambassadors.length}
        countLabel={ambassadors.length === 1 ? 'ambassador' : 'ambassadors'}
        description="Mozilla Student Ambassadors by team and semester, shown on the public Ambassadors page."
        actions={
          <>
            {!upcoming && (
              <LinkButton variant="ws-secondary" size="ws" href={siteHref(`/ambassadors?semester=${semester}`)}>
                Public page<span className="sr-only"> for {label}</span>{' '}
                <ArrowUpRight aria-hidden className="text-ws-icon" />
              </LinkButton>
            )}
            {canCreate && (
              <Button
                ref={createRef}
                variant="ws-primary"
                size="ws"
                aria-keyshortcuts={hotkeyAria('c')}
                onClick={openNew}
              >
                <Plus aria-hidden /> New ambassador
              </Button>
            )}
          </>
        }
      />

      <nav aria-labelledby="semester-switcher-label" className="mb-4 grid gap-1.5">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <span id="semester-switcher-label" className="text-[13px] font-medium text-ws-text">
            Semester
          </span>
          <span className="text-xs text-ws-muted">
            Showing the last {limit} {limit === 1 ? 'semester' : 'semesters'} and the next one. Older semesters aren’t
            kept here.
          </span>
        </div>
        <ul
          ref={switcherRef}
          className="flex gap-1 overflow-x-auto rounded-[var(--ws-radius)] border border-ws-border bg-ws-subtle p-1"
        >
          {semesters.map((option) => {
            const selected = option.value === semester;
            return (
              <li key={option.value} className="shrink-0">
                <Link
                  href={semesterHref(option.value)}
                  aria-current={selected ? 'page' : undefined}
                  scroll={false}
                  className={cn(
                    'flex h-11 items-center gap-1.5 rounded-[var(--ws-radius-sm)] px-3 text-sm font-medium whitespace-nowrap transition-colors duration-100 motion-reduce:transition-none sm:h-8 sm:text-[13px]',
                    selected
                      ? 'bg-ws-surface text-ws-text shadow-ws-raised ring-1 ring-ws-border'
                      : 'text-ws-muted hover:bg-ws-hover hover:text-ws-text'
                  )}
                >
                  {option.label}
                  {option.upcoming && <span className="text-xs font-normal text-ws-muted">· Next</span>}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      <p aria-live="polite" aria-atomic="true" className="sr-only">
        {announcement}
      </p>

      {upcoming && !loadError && (
        <InlineAlert tone="info" live={false} className="mb-4">
          {label} hasn’t started yet. This roster becomes public when the semester starts.
        </InlineAlert>
      )}

      <div key={semester}>
        {loadError ? (
          <InlineAlert tone="warning" title="Ambassadors aren’t available yet">
            {loadError}
          </InlineAlert>
        ) : (
          <Panel aria-label={`Ambassadors for ${label}`}>
            {ambassadors.length === 0 ? (
              <EmptyState
                icon={IdCard}
                title={`No ambassadors for ${label}`}
                description={
                  teams.length === 0
                    ? 'No teams exist yet. Teams are set up in the database.'
                    : upcoming
                      ? 'Add students to a team for this semester. This roster becomes public when the semester starts.'
                      : 'Add students to a team for this semester. They appear on the public page right away.'
                }
                action={
                  canCreate && (
                    <Button variant="ws-secondary" size="ws" onClick={openNew}>
                      <Plus aria-hidden /> New ambassador
                    </Button>
                  )
                }
              />
            ) : (
              <DataTable
                aria-label={`Ambassadors for ${label}`}
                className="table-fixed"
                columns={columns}
                data={inTeam}
                getRowId={(ambassador) => `${ambassador.student}-${ambassador.team}`}
                globalFilter={search}
                globalFilterFn={matchesSearch}
                toolbar={(table) => (
                  <div className="flex flex-col gap-2 border-b border-ws-border bg-ws-subtle p-2 sm:flex-row sm:items-center sm:justify-between">
                    <div className="relative min-w-0 sm:w-64">
                      <Search
                        className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ws-icon sm:left-2.5 sm:size-3.5"
                        aria-hidden
                      />
                      <Input
                        ref={searchRef}
                        aria-label="Search ambassadors"
                        aria-keyshortcuts={hotkeyAria('f')}
                        placeholder="Search ambassadors…"
                        type="search"
                        value={search}
                        onChange={(event) => setSearch(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === 'Escape' && search) {
                            event.preventDefault();
                            setSearch('');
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
                        aria-label="Filter by team"
                      >
                        {[{ id: 'all' as const, name: 'All', count: ambassadors.length }, ...teamOptions].map(
                          (option) => {
                            const active = team === option.id;
                            return (
                              <Button
                                key={option.id}
                                type="button"
                                variant="ws-ghost"
                                size="ws-sm"
                                aria-pressed={active}
                                onClick={() => setTeam(option.id)}
                                className={cn(
                                  'shrink-0 gap-1.5 font-medium',
                                  active &&
                                    'bg-ws-surface text-ws-text shadow-ws-raised ring-1 ring-ws-border hover:bg-ws-surface'
                                )}
                              >
                                {option.name}
                                <span className="text-xs font-normal tabular-nums text-ws-muted">{option.count}</span>
                              </Button>
                            );
                          }
                        )}
                      </div>
                      <DataTableViewOptions table={table} />
                    </div>
                  </div>
                )}
                empty={
                  <EmptyState
                    icon={SearchX}
                    title="No matching ambassadors"
                    description={search.trim() ? `Nothing matches “${search.trim()}”.` : 'Nobody on this team yet.'}
                    action={
                      filtered && (
                        <Button
                          type="button"
                          variant="ws-secondary"
                          size="ws"
                          onClick={() => {
                            setSearch('');
                            setTeam('all');
                            searchRef.current?.focus();
                          }}
                        >
                          Clear filters
                        </Button>
                      )
                    }
                  />
                }
              />
            )}
          </Panel>
        )}
      </div>

      {canCreate && (
        <p className="mt-3 hidden flex-wrap items-center gap-x-1.5 text-xs text-ws-muted sm:flex">
          <ChordHint letter="c" /> new ambassador · <ChordHint letter="f" /> search · click a column heading to sort ·{' '}
          <Kbd>Esc</Kbd> close a dialog
        </p>
      )}

      {!loadError && (
        <AmbassadorDialog
          key={dialogKey}
          open={dialogOpen}
          onOpenChange={setDialogOpen}
          ambassador={editing === 'new' ? undefined : editing}
          teams={teams}
          semesters={semesters}
          defaultSemester={semester}
          canRenameStudents={canRenameStudents}
          uploadEnabled={uploadEnabled}
          returnFocus={returnFocus}
          onSaved={(text) => toast.success(text)}
        />
      )}

      {removing && (
        <RemoveAmbassadorDialog
          ambassador={removing}
          semesterLabel={label}
          upcoming={upcoming}
          // stays mounted until its close animation finishes; only then is it dropped
          onClose={() => setRemoving(null)}
          returnFocus={returnFocus}
          afterRemoveFocus={() => neighbourAction(removing)}
          onRemoved={(text) => toast.success(text)}
        />
      )}
    </div>
  );
}

function AmbassadorActions({
  ambassador,
  onEdit,
  onRemove,
}: {
  ambassador: OfficerAmbassador;
  onEdit: () => void;
  onRemove: () => void;
}) {
  const pendingAction = useRef<null | (() => void)>(null);

  return (
    <div className="flex items-center justify-end gap-1">
      {ambassador.linkedinUrl && (
        <a
          href={ambassador.linkedinUrl}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`${ambassador.fullName} on LinkedIn (opens in a new tab)`}
          className={buttonVariants({
            variant: 'ws-ghost',
            size: 'ws-icon-sm',
            className: 'text-ws-icon hover:text-[#0a66c2]',
          })}
        >
          <FaLinkedin aria-hidden className="size-4" />
        </a>
      )}
      <DropdownMenu
        onOpenChangeComplete={(open) => {
          // act once the menu has closed and focus is back on its trigger
          if (!open && pendingAction.current) {
            const action = pendingAction.current;
            pendingAction.current = null;
            action();
          }
        }}
      >
        <DropdownMenuTrigger
          render={
            <Button
              type="button"
              variant="ws-ghost"
              size="ws-icon-sm"
              data-ambassador-actions={`${ambassador.student}-${ambassador.team}`}
              aria-label={`More actions for ${ambassador.fullName}`}
              className="text-ws-icon"
            />
          }
        >
          <MoreHorizontal aria-hidden />
        </DropdownMenuTrigger>
        <DropdownMenuContent data-workspace="" align="end" className="w-48 p-1 shadow-ws-overlay">
          <DropdownMenuItem
            className="min-h-11 text-[13px] sm:min-h-8"
            onClick={() => (pendingAction.current = onEdit)}
          >
            <PencilLine aria-hidden />
            Edit ambassador
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            variant="destructive"
            className="min-h-11 text-[13px] sm:min-h-8"
            onClick={() => (pendingAction.current = onRemove)}
          >
            <Trash2 aria-hidden />
            Remove…
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

function RemoveAmbassadorDialog({
  ambassador,
  semesterLabel,
  upcoming,
  onClose,
  onRemoved,
  returnFocus,
  afterRemoveFocus,
}: {
  ambassador: OfficerAmbassador;
  semesterLabel: string;
  /** upcoming rosters aren't public yet, so removal doesn't change the public page */
  upcoming: boolean;
  onClose: () => void;
  onRemoved: (message: string) => void;
  returnFocus: () => HTMLElement | null;
  /** picks the element to focus once this ambassador is gone (looked up before the row disappears) */
  afterRemoveFocus: () => HTMLElement | null;
}) {
  const [open, setOpen] = useState(true);
  const removedFocus = useRef<HTMLElement | null>(null);
  const removed = useRef(false);
  const [state, action, pending] = useActionState(
    async (previous: FormResult, data: FormData) => {
      removedFocus.current = afterRemoveFocus();
      const result = await deleteAmbassador(previous, data);
      if (result.success) {
        removed.current = true;
        setOpen(false);
        onRemoved(result.message);
      }
      return result;
    },
    { message: '' }
  );

  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (!pending && !value) setOpen(false);
      }}
      onOpenChangeComplete={(value) => {
        if (!value) onClose();
      }}
    >
      <DialogContent
        data-workspace=""
        showCloseButton={!pending}
        finalFocus={() => {
          if (!removed.current) return returnFocus() ?? true;
          const target = removedFocus.current;
          return target?.isConnected ? target : (returnFocus() ?? true);
        }}
        className="rounded-[var(--ws-radius-lg)] shadow-ws-overlay ring-ws-border sm:max-w-md"
      >
        <DialogHeader className="pr-8">
          <DialogTitle className="text-base text-ws-text">Remove this ambassador?</DialogTitle>
          <DialogDescription className="text-[13px] leading-5 text-ws-muted">
            <span className="font-medium text-ws-text">{ambassador.fullName}</span> will be removed from{' '}
            {ambassador.teamName} for {semesterLabel}
            {upcoming ? '' : ' and disappear from the public page'}. Other semesters aren’t affected.
          </DialogDescription>
        </DialogHeader>
        <form action={action} aria-busy={pending} className="grid gap-4">
          <input type="hidden" name="student" value={ambassador.student} />
          <input type="hidden" name="team" value={ambassador.team} />
          <input type="hidden" name="semester" value={ambassador.semester} />
          {state.message && !state.success && <InlineAlert tone="error">{state.message}</InlineAlert>}
          <DialogFooter className="border-ws-border bg-ws-subtle">
            <DialogClose render={<Button type="button" variant="ws-secondary" size="ws" disabled={pending} />}>
              Cancel
            </DialogClose>
            <Button type="submit" variant="ws-danger" size="ws" disabled={pending}>
              {pending && <Loader2 aria-hidden className="motion-safe:animate-spin" />}
              {pending ? 'Removing…' : 'Remove ambassador'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
