'use client';

import { useActionState, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowUpRight, IdCard, Loader2, MoreHorizontal, PencilLine, Plus, Trash2 } from 'lucide-react';
import { FaLinkedin } from 'react-icons/fa';
import { Badge } from '@/components/ui/badge';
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
import { EmptyState } from '@/components/workspace/EmptyState';
import { InlineAlert } from '@/components/workspace/InlineAlert';
import { ChordHint, Kbd } from '@/components/workspace/Kbd';
import { PageHeader } from '@/components/workspace/PageHeader';
import { Panel } from '@/components/workspace/Panel';
import { hotkeyAria, useHotkey } from '@/components/workspace/use-hotkey';
import type { AmbassadorTeam, OfficerAmbassador, VisitorAmbassador } from '@/lib/officers/ambassadors';
import type { FormResult } from '@/lib/officers/form-actions';
import { cn } from '@/lib/utils';
import { deleteAmbassador } from './ambassador-actions';
import { AmbassadorDialog, type SemesterOption } from './AmbassadorForm';

type Feedback = { tone: 'success' | 'error'; text: string };

const semesterHref = (semester: string) => `/dashboard?view=ambassadors&semester=${semester}`;

function initials(name: string) {
  const words = name.trim().split(/\s+/).filter(Boolean);
  return (words.length > 1 ? words[0][0] + words[words.length - 1][0] : (words[0]?.slice(0, 2) ?? '?')).toUpperCase();
}

export default function AmbassadorBoard({
  semester,
  semesters,
  limit,
  teams,
  ambassadors,
  readOnly = false,
  canRenameStudents = false,
  uploadEnabled = false,
  loadError,
}: {
  semester: string;
  semesters: SemesterOption[];
  limit: number;
  teams: AmbassadorTeam[];
  ambassadors: (VisitorAmbassador | OfficerAmbassador)[];
  readOnly?: boolean;
  /** admins may rename a student's shared record from the edit dialog */
  canRenameStudents?: boolean;
  uploadEnabled?: boolean;
  /** setup problem (e.g. migration 11 not applied): shown in place of the list */
  loadError?: string;
}) {
  const createRef = useRef<HTMLButtonElement>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  // the target outlives `dialogOpen` so the dialog keeps its content while it animates closed
  const [editing, setEditing] = useState<OfficerAmbassador | 'new'>('new');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [dialogKey, setDialogKey] = useState(0);
  const [removing, setRemoving] = useState<OfficerAmbassador | null>(null);
  const current = semesters.find((option) => option.value === semester);
  const label = current?.label ?? semester;
  const upcoming = Boolean(current?.upcoming);
  const canCreate = !readOnly && !loadError && teams.length > 0;
  const switcherRef = useRef<HTMLUListElement>(null);
  const [announcement, setAnnouncement] = useState('');
  const previousSemester = useRef(semester);

  // switching semesters keeps this board mounted (only the roster is keyed): keep the selected link in view,
  // and announce what changed
  useEffect(() => {
    if (previousSemester.current === semester) return;
    previousSemester.current = semester;
    setFeedback(null);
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

  const byTeam = teams
    .map((team) => ({ team, members: ambassadors.filter((ambassador) => ambassador.team === team.id) }))
    .filter(({ members }) => members.length > 0);
  // a team that is missing from the teams list still shows its members
  for (const ambassador of ambassadors) {
    if (!teams.some((team) => team.id === ambassador.team) && !byTeam.some(({ team }) => team.id === ambassador.team)) {
      byTeam.push({
        team: { id: ambassador.team, name: ambassador.teamName, description: null },
        members: ambassadors.filter((other) => other.team === ambassador.team),
      });
    }
  }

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
              <LinkButton variant="ws-secondary" size="ws" href={`/ambassadors?semester=${semester}`}>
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

      {readOnly && (
        <InlineAlert tone="locked" live={false} title="View-only access" className="mb-4">
          Your Visitor role can browse ambassadors but not add, edit, or remove them. Ask a workspace admin to make you
          an Editor.
        </InlineAlert>
      )}

      <p aria-live="polite" aria-atomic="true" className="sr-only">
        {announcement}
      </p>

      {upcoming && !loadError && (
        <InlineAlert tone="info" live={false} className="mb-4">
          {label} hasn’t started yet. This roster becomes public when the semester starts.
        </InlineAlert>
      )}

      <div aria-live="polite" aria-atomic="true">
        {feedback && (
          <InlineAlert tone={feedback.tone} live={false} onDismiss={() => setFeedback(null)} className="mb-4">
            {feedback.text}
          </InlineAlert>
        )}
      </div>

      <div key={semester}>
        {loadError ? (
          <InlineAlert tone="warning" title="Ambassadors aren’t available yet">
            {loadError}
          </InlineAlert>
        ) : byTeam.length === 0 ? (
          <Panel aria-label={`Ambassadors for ${label}`}>
            <EmptyState
              icon={IdCard}
              title={`No ambassadors for ${label}`}
              description={
                teams.length === 0
                  ? 'No teams exist yet. Teams are set up in the database.'
                  : readOnly
                    ? 'Nobody has been added for this semester yet.'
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
          </Panel>
        ) : (
          <div className="grid gap-4">
            {byTeam.map(({ team, members }) => (
              <Panel key={team.id} aria-labelledby={`team-${team.id}-heading`}>
                <div className="flex items-center justify-between gap-2 border-b border-ws-border bg-ws-subtle px-4 py-2 sm:px-5">
                  <h2 id={`team-${team.id}-heading`} className="text-[13px] font-semibold text-ws-text">
                    {team.name}
                  </h2>
                  <span className="text-xs text-ws-muted tabular-nums">
                    {members.length} {members.length === 1 ? 'member' : 'members'}
                  </span>
                </div>
                <ul className="divide-y divide-ws-border">
                  {members.map((ambassador, index) => (
                    <AmbassadorRow
                      key={'student' in ambassador ? ambassador.student : index}
                      ambassador={ambassador}
                      readOnly={readOnly}
                      onEdit={() => {
                        if ('student' in ambassador) openDialog(ambassador);
                      }}
                      onRemove={() => {
                        rememberFocus();
                        if ('student' in ambassador) setRemoving(ambassador);
                      }}
                    />
                  ))}
                </ul>
              </Panel>
            ))}
          </div>
        )}
      </div>

      {canCreate && (
        <p className="mt-3 hidden flex-wrap items-center gap-x-1.5 text-xs text-ws-muted sm:flex">
          <ChordHint letter="c" /> new ambassador · <Kbd>Esc</Kbd> close a dialog
        </p>
      )}

      {!readOnly && !loadError && (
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
          onSaved={(text) => setFeedback({ tone: 'success', text })}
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
          onRemoved={(text) => setFeedback({ tone: 'success', text })}
        />
      )}
    </div>
  );
}

function AmbassadorRow({
  ambassador,
  readOnly,
  onEdit,
  onRemove,
}: {
  ambassador: OfficerAmbassador | VisitorAmbassador;
  readOnly: boolean;
  onEdit: () => void;
  onRemove: () => void;
}) {
  const pendingAction = useRef<null | (() => void)>(null);

  return (
    <li className={cn('flex min-h-14 items-center gap-3 px-4 py-2 sm:px-5', !readOnly && 'hover:bg-ws-hover')}>
      <span className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-rcc-violet text-xs font-semibold text-white">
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
      <span className="grid min-w-0 flex-1">
        <span className="truncate text-sm font-medium text-ws-text">{ambassador.fullName}</span>
        <span className="truncate text-xs text-ws-muted">{ambassador.role}</span>
      </span>
      {/lead/i.test(ambassador.role) && (
        <Badge variant="ws-accent" className="max-sm:hidden">
          Lead
        </Badge>
      )}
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
      {!readOnly && 'student' in ambassador && (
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
      )}
    </li>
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
