'use client';

import { useActionState, useCallback, useMemo, useRef, useState } from 'react';
import type { ColumnDef, FilterFn } from '@tanstack/react-table';
import { Loader2, Lock, MailPlus, MoreHorizontal, Search, SearchX, UserMinus, UsersRound, X } from 'lucide-react';
import OfficerAvatar from '@/components/OfficerAvatar';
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { DataTable, DataTableColumnHeader } from '@/components/workspace/data-table';
import { EmptyState } from '@/components/workspace/EmptyState';
import { PanelHeader } from '@/components/workspace/Panel';
import { toast } from '@/components/ui/sonner';
import { promiseToast, reauthToast } from '@/components/workspace/promise-toast';
import { isProtectedAdminEmail, type OfficerRole } from '@/lib/officers/email';
import type { OfficerMember } from '@/lib/officers/members';
import { resendInvitation, updateEditor, type FormResult } from '../officers/actions';
import { EditorForm, RevokeAccessDialog, type MemberFeedback } from '../officers/OfficerForms';
import RoleDropdown from '../officers/RoleDropdown';
import { cn } from '@/lib/utils';

const roleLabel: Record<OfficerRole, string> = { admin: 'Admin', editor: 'Editor' };

// fixed time zone, so the server render and hydration agree
const linkExpiryFormat = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Los_Angeles',
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
});

function InviteLinkStatus({ linkExpiresAt }: { linkExpiresAt: string | null }) {
  return (
    <span className="text-xs text-ws-muted">
      <span className="sr-only">Account pending: they haven’t set up a sign-in method yet. </span>
      {linkExpiresAt
        ? `Invited · link expires ${linkExpiryFormat.format(new Date(linkExpiresAt))}`
        : 'Invited · link expired, resend the invite'}
    </span>
  );
}

function RoleSelect({ email, role }: { email: string; role: OfficerRole }) {
  const formRef = useRef<HTMLFormElement>(null);
  const roleInputRef = useRef<HTMLInputElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  /** every change is into or out of Admin, so it waits here for confirmation */
  const [pendingRole, setPendingRole] = useState<OfficerRole | null>(null);
  const expectedRoleRef = useRef<HTMLInputElement>(null);
  const [, action, pending] = useActionState(
    async (previous: FormResult, form: FormData) => {
      const result = await promiseToast(updateEditor(previous, form), { loading: `Updating ${email}’s role…` });
      setPendingRole(null);
      return result;
    },
    { message: '' }
  );

  function submitRole(nextRole: OfficerRole) {
    if (!roleInputRef.current || !expectedRoleRef.current || !formRef.current?.isConnected) return;
    roleInputRef.current.value = nextRole;
    // the server applies the change only if the member still has the role shown here
    expectedRoleRef.current.value = role;
    formRef.current.requestSubmit();
  }

  const grantingAdmin = pendingRole === 'admin';

  return (
    <form ref={formRef} action={action} aria-busy={pending}>
      <input type="hidden" name="operation" value="set-role" />
      <input type="hidden" name="email" value={email} />
      <input ref={roleInputRef} type="hidden" name="role" defaultValue={role} />
      <input ref={expectedRoleRef} type="hidden" name="expectedRole" defaultValue={role} />
      <div ref={dropdownRef}>
        <RoleDropdown
          compact
          value={role}
          disabled={pending}
          ariaLabel={`Role for ${email}`}
          onValueChange={(nextRole) => {
            if (nextRole !== role) setPendingRole(nextRole);
          }}
        />
      </div>
      <Dialog
        open={pendingRole !== null}
        onOpenChange={(open) => {
          if (!open && !pending) setPendingRole(null);
        }}
      >
        <DialogContent
          data-workspace=""
          showCloseButton={!pending}
          finalFocus={() => dropdownRef.current?.querySelector('button') ?? true}
          className="rounded-[var(--ws-radius-lg)] shadow-ws-overlay ring-ws-border sm:max-w-md"
        >
          <DialogHeader className="pr-8">
            <DialogTitle className="text-base text-ws-text">
              {grantingAdmin ? 'Make this member an Admin?' : 'Remove Admin access?'}
            </DialogTitle>
            <DialogDescription className="text-[13px] leading-5 text-ws-muted">
              <span className="font-medium break-all text-ws-text">{email}</span>{' '}
              {grantingAdmin
                ? 'will be able to invite and remove members and change anyone’s role.'
                : 'will become an Editor and can no longer manage members.'}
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
              onClick={() => pendingRole && submitRole(pendingRole)}
            >
              {pending && <Loader2 aria-hidden className="motion-safe:animate-spin" />}
              {pending ? 'Saving…' : `Make ${pendingRole ? roleLabel[pendingRole] : ''}`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </form>
  );
}

function MemberActions({
  email,
  role,
  pendingInvite,
  onRevoked,
}: {
  email: string;
  role: OfficerRole;
  /** no sign-in method yet: offer Resend invite */
  pendingInvite: boolean;
  onRevoked: (message: string) => void;
}) {
  const [revokeOpen, setRevokeOpen] = useState(false);
  const openAfterClose = useRef(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [resending, setResending] = useState(false);

  async function resend() {
    setResending(true);
    const form = new FormData();
    form.set('email', email);
    await promiseToast(resendInvitation({ message: '' }, form), { loading: `Sending a new invite to ${email}…` });
    setResending(false);
  }

  return (
    <>
      <DropdownMenu
        onOpenChangeComplete={(open) => {
          // open the confirmation only once the menu has closed, so focus moves cleanly into the dialog
          if (!open && openAfterClose.current) {
            openAfterClose.current = false;
            setRevokeOpen(true);
          }
        }}
      >
        <DropdownMenuTrigger
          ref={triggerRef}
          render={
            <Button
              type="button"
              variant="ws-ghost"
              size="ws-icon-sm"
              aria-label={`More actions for ${email}`}
              className="text-ws-icon"
            />
          }
        >
          <MoreHorizontal aria-hidden />
        </DropdownMenuTrigger>
        <DropdownMenuContent data-workspace="" align="end" className="w-48 p-1 shadow-ws-overlay">
          {pendingInvite && (
            <DropdownMenuItem
              className="min-h-11 text-[13px] sm:min-h-8"
              disabled={resending}
              onClick={() => void resend()}
            >
              {resending ? <Loader2 aria-hidden className="motion-safe:animate-spin" /> : <MailPlus aria-hidden />}
              {resending ? 'Sending…' : 'Resend invite'}
            </DropdownMenuItem>
          )}
          <DropdownMenuItem
            variant="destructive"
            className="min-h-11 text-[13px] sm:min-h-8"
            onClick={() => (openAfterClose.current = true)}
          >
            <UserMinus aria-hidden />
            Remove access…
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <RevokeAccessDialog
        email={email}
        role={role}
        open={revokeOpen}
        onOpenChange={setRevokeOpen}
        onRevoked={onRevoked}
        finalFocus={triggerRef}
      />
    </>
  );
}

type MemberRow = OfficerMember & { isYou: boolean; protectedAdmin: boolean; editable: boolean };

const matchesSearch: FilterFn<MemberRow> = (row, _columnId, query: string) => {
  const needle = query.trim().toLowerCase();
  const { name, email, role } = row.original;
  return !needle || [name ?? '', email, roleLabel[role]].some((text) => text.toLowerCase().includes(needle));
};

export default function EditorList({
  editors,
  currentEmail,
  inviteIntro,
}: {
  editors: OfficerMember[];
  currentEmail?: string;
  /** server-rendered text shown above the invite form */
  inviteIntro?: React.ReactNode;
}) {
  // Invite results show as toasts; role changes and resends use promise toasts (see promise-toast.ts). A session too
  // old for access changes gets a lasting toast with a “Sign in again” action.
  const setFeedback = useCallback((feedback: MemberFeedback) => {
    if (!feedback) return;
    if (feedback.reauth) return reauthToast(feedback.text);
    if (feedback.tone === 'success') toast.success(feedback.text);
    else toast.error(feedback.text);
  }, []);
  const list = useRef<HTMLTableElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const [search, setSearch] = useState('');

  const rows = useMemo<MemberRow[]>(
    () =>
      editors.map((member) => {
        const protectedAdmin = isProtectedAdminEmail(member.email);
        const isYou = Boolean(currentEmail && member.email.toLowerCase() === currentEmail.toLowerCase());
        return { ...member, isYou, protectedAdmin, editable: !isYou && !protectedAdmin };
      }),
    [editors, currentEmail]
  );

  const columns = useMemo<ColumnDef<MemberRow>[]>(
    () => [
      {
        id: 'member',
        accessorFn: (member) => (member.name || member.email).toLowerCase(),
        header: ({ column }) => <DataTableColumnHeader column={column} title="Member" />,
        enableHiding: false,
        meta: {
          headClassName: 'pl-4 sm:pl-5',
          cellClassName: 'py-2.5 pl-4 whitespace-normal max-sm:w-full max-sm:pt-3 max-sm:pr-4 max-sm:pb-0 sm:pl-5',
        },
        cell: ({ row: { original: member } }) => (
          <div className="flex min-w-0 items-center gap-3">
            <OfficerAvatar email={member.email} name={member.name} image={member.image} size="sm" />
            <span className="grid min-w-0">
              <span className={cn('text-sm [overflow-wrap:anywhere] text-ws-text', member.name && 'font-medium')}>
                {member.name || member.email}
                {member.isYou && <span className="ml-1.5 text-xs font-normal text-ws-muted">(you)</span>}
              </span>
              {member.name && <span className="text-xs [overflow-wrap:anywhere] text-ws-muted">{member.email}</span>}
              {member.status === 'invited' && <InviteLinkStatus linkExpiresAt={member.linkExpiresAt} />}
            </span>
          </div>
        ),
      },
      {
        id: 'role',
        // Admins first when sorted ascending
        accessorFn: (member) => (member.protectedAdmin ? 'admin' : member.role),
        header: ({ column }) => <DataTableColumnHeader column={column} title="Role" />,
        enableHiding: false,
        meta: {
          headClassName: 'w-32 sm:w-40',
          // phones: starts under the name (16px padding + 24px avatar + 12px gap)
          cellClassName: 'max-sm:flex max-sm:min-h-11 max-sm:flex-1 max-sm:items-center max-sm:py-1 max-sm:pl-[52px]',
        },
        cell: ({ row: { original: member } }) =>
          member.isYou || member.protectedAdmin ? (
            // the server refuses self-demotion and self-removal, and protected admins can't be changed
            <span
              className="inline-flex items-center gap-1.5 text-[13px] text-ws-text"
              title={
                member.protectedAdmin ? 'Protected: this admin can’t be changed' : 'You can’t change your own role'
              }
            >
              {member.protectedAdmin ? 'Admin' : roleLabel[member.role]}
              {member.protectedAdmin && <Lock aria-hidden className="size-3 text-ws-icon" />}
              <span className="sr-only">
                {member.protectedAdmin
                  ? ', protected: this admin’s role and access can’t be changed'
                  : ', your own role'}
              </span>
            </span>
          ) : (
            <RoleSelect email={member.email} role={member.role} />
          ),
      },
      {
        id: 'actions',
        enableSorting: false,
        enableHiding: false,
        header: () => <span className="sr-only">Actions</span>,
        meta: { headClassName: 'w-10 pr-2 sm:w-12 sm:pr-5', cellClassName: 'pr-2 text-right max-sm:py-1 sm:pr-5' },
        cell: ({ row: { original: member } }) =>
          member.editable && (
            <MemberActions
              email={member.email}
              role={member.role}
              pendingInvite={member.status === 'invited'}
              onRevoked={(message) => {
                toast.success(message);
                requestAnimationFrame(() => list.current?.focus());
              }}
            />
          ),
      },
    ],
    []
  );

  return (
    <>
      <PanelHeader id="invite-heading" title="Invite a member">
        {inviteIntro}
        <EditorForm onFeedback={setFeedback} />
      </PanelHeader>

      <h2 id="members-heading" className="sr-only">
        Members
      </h2>

      {editors.length ? (
        <DataTable
          ref={list}
          tabIndex={-1}
          aria-labelledby="members-heading"
          className="outline-none"
          columns={columns}
          data={rows}
          getRowId={(member) => member.email}
          globalFilter={search}
          globalFilterFn={matchesSearch}
          // phones: no column headings; each row stacks the member over their role
          hideHeaderOnMobile
          // only rows with controls get a hover state; read-only rows stay still
          rowClassName={(row) =>
            cn('max-sm:flex max-sm:flex-wrap max-sm:items-center', !row.original.editable && 'hover:bg-transparent')
          }
          toolbar={() => (
            <div className="border-b border-ws-border bg-ws-subtle p-2">
              <div className="relative min-w-0 sm:w-64">
                <Search
                  className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ws-icon sm:left-2.5 sm:size-3.5"
                  aria-hidden
                />
                <Input
                  ref={searchRef}
                  aria-label="Search members"
                  placeholder="Search members…"
                  type="search"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Escape' && search) {
                      event.preventDefault();
                      setSearch('');
                    }
                  }}
                  className="h-11 rounded-[var(--ws-radius)] border-ws-input-border bg-ws-surface pr-10 pl-9 text-base shadow-none placeholder:text-ws-muted sm:h-9 sm:pl-8 sm:text-[13px] [&::-webkit-search-cancel-button]:hidden"
                />
                {search && (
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
                )}
              </div>
            </div>
          )}
          empty={
            <EmptyState
              icon={SearchX}
              title="No matching members"
              description={`Nothing matches “${search.trim()}”.`}
              headingLevel="h3"
              action={
                <Button
                  type="button"
                  variant="ws-secondary"
                  size="ws"
                  onClick={() => {
                    setSearch('');
                    searchRef.current?.focus();
                  }}
                >
                  Clear search
                </Button>
              }
            />
          }
        />
      ) : (
        <EmptyState
          icon={UsersRound}
          title="No members yet"
          description="Invite an officer above. They’ll appear here once they have access."
          headingLevel="h3"
        />
      )}
    </>
  );
}
