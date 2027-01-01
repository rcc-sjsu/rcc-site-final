'use client';

import { useActionState, useRef, useState } from 'react';
import { Loader2, Lock, MoreHorizontal, UserMinus, UsersRound } from 'lucide-react';
import OfficerAvatar from '@/components/OfficerAvatar';
import { Badge } from '@/components/ui/badge';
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
import { EmptyState } from '@/components/workspace/EmptyState';
import { InlineAlert } from '@/components/workspace/InlineAlert';
import { PanelHeader } from '@/components/workspace/Panel';
import { isProtectedAdminEmail, type OfficerRole } from '@/lib/officers/email';
import type { OfficerMember } from '@/lib/officers/members';
import { updateEditor, type FormResult } from '../officers/actions';
import { EditorForm, RevokeAccessDialog, type MemberFeedback } from '../officers/OfficerForms';
import ReauthAlert from '../officers/ReauthAlert';
import RoleDropdown from '../officers/RoleDropdown';
import { cn } from '@/lib/utils';

const roleLabel: Record<OfficerRole, string> = { admin: 'Admin', editor: 'Editor', visitor: 'Visitor' };

function RoleSelect({
  email,
  role,
  onFeedback,
}: {
  email: string;
  role: OfficerRole;
  onFeedback: (feedback: MemberFeedback) => void;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const roleInputRef = useRef<HTMLInputElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  /** a change into or out of Admin waits here for confirmation; Editor ↔ Visitor applies straight away */
  const [pendingRole, setPendingRole] = useState<OfficerRole | null>(null);
  /** the role to go back to if the change that's in flight gets undone (Editor ↔ Visitor only) */
  const undoRoleRef = useRef<{ to: OfficerRole; expected: OfficerRole } | null>(null);
  const expectedRoleRef = useRef<HTMLInputElement>(null);
  const [, action, pending] = useActionState(
    async (previous: FormResult, form: FormData) => {
      const undoTo = undoRoleRef.current;
      undoRoleRef.current = null;
      const result = await updateEditor(previous, form);
      setPendingRole(null);
      onFeedback({
        tone: result.success ? 'success' : 'error',
        text: result.message,
        reauth: result.reauth,
        // Undo only succeeds if the member still has the role this change wrote;
        // the server rejects it if another admin has changed it since.
        undo: result.success && undoTo ? () => submitRole(undoTo.to, null, undoTo.expected) : undefined,
      });
      return result;
    },
    { message: '' }
  );

  function submitRole(nextRole: OfficerRole, undoTo: OfficerRole | null = null, expected: OfficerRole = role) {
    if (!roleInputRef.current || !expectedRoleRef.current || !formRef.current?.isConnected) return;
    onFeedback(null);
    undoRoleRef.current = undoTo ? { to: undoTo, expected: nextRole } : null;
    roleInputRef.current.value = nextRole;
    expectedRoleRef.current.value = expected;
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
            if (nextRole === role) return;
            if (nextRole === 'admin' || role === 'admin') setPendingRole(nextRole);
            else submitRole(nextRole, role);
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
                : `will become ${pendingRole === 'visitor' ? 'a Visitor' : 'an Editor'} and can no longer manage members.`}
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
  onRevoked,
}: {
  email: string;
  role: OfficerRole;
  onRevoked: (message: string) => void;
}) {
  const [revokeOpen, setRevokeOpen] = useState(false);
  const openAfterClose = useRef(false);
  const triggerRef = useRef<HTMLButtonElement>(null);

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
  // one feedback channel for the whole panel: invites, role changes and removals all report here
  const [feedback, setFeedback] = useState<MemberFeedback>(null);
  const list = useRef<HTMLUListElement>(null);

  return (
    <>
      <PanelHeader id="invite-heading" title="Invite a member">
        {inviteIntro}
        <EditorForm onFeedback={setFeedback} />
      </PanelHeader>

      <div aria-live="polite" aria-atomic="true">
        {feedback?.reauth ? (
          <ReauthAlert message={feedback.text} />
        ) : (
          feedback && (
            <InlineAlert
              tone={feedback.tone}
              live={false}
              flush
              onDismiss={() => setFeedback(null)}
              action={
                feedback.undo && (
                  <Button type="button" variant="ws-secondary" size="ws-sm" onClick={feedback.undo}>
                    Undo
                  </Button>
                )
              }
            >
              {feedback.text}
            </InlineAlert>
          )
        )}
      </div>

      <div className="flex items-center justify-between border-b border-ws-border px-4 py-2 text-xs font-medium text-ws-muted sm:px-5">
        <h2 id="members-heading">Members</h2>
        <span aria-hidden className="max-sm:hidden">
          Role
        </span>
      </div>

      {editors.length ? (
        <ul
          ref={list}
          tabIndex={-1}
          aria-labelledby="members-heading"
          className="divide-y divide-ws-border outline-none"
        >
          {editors.map(({ email, role, name, image, status }) => {
            const protectedAdmin = isProtectedAdminEmail(email);
            const isYou = Boolean(currentEmail && email.toLowerCase() === currentEmail.toLowerCase());
            const editable = !isYou && !protectedAdmin;
            return (
              <li
                key={email}
                className={cn(
                  'flex flex-col gap-2 px-4 py-3 sm:min-h-13 sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:px-5 sm:py-2',
                  // only rows with controls get a hover state; read-only rows stay still
                  editable && 'hover:bg-ws-hover'
                )}
              >
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <OfficerAvatar email={email} name={name} image={image} size="sm" />
                  <span className="grid min-w-0">
                    {name && <span className="text-sm font-medium [overflow-wrap:anywhere] text-ws-text">{name}</span>}
                    <span
                      className={cn(
                        '[overflow-wrap:anywhere]',
                        name ? 'text-xs text-ws-muted' : 'text-sm text-ws-text'
                      )}
                    >
                      {email}
                    </span>
                  </span>
                  {isYou && <Badge variant="ws-neutral">You</Badge>}
                  {status === 'invited' && (
                    <Badge variant="ws-warning" className="shrink-0">
                      Account pending
                      <span className="sr-only">: invited; their account hasn’t been created yet</span>
                    </Badge>
                  )}
                </div>
                {isYou ? (
                  // the server refuses self-demotion and self-removal, so your own row is read-only
                  <span className="flex items-center gap-2 pl-9 sm:pl-0">
                    <Badge variant={role === 'admin' ? 'ws-accent' : 'ws-neutral'}>{roleLabel[role]}</Badge>
                    <span className="text-xs text-ws-muted">
                      {protectedAdmin ? 'Protected' : 'You can’t change your own role'}
                    </span>
                  </span>
                ) : protectedAdmin ? (
                  <span className="flex items-center gap-2 pl-9 sm:pl-0">
                    <Badge variant="ws-accent">Admin</Badge>
                    <span className="inline-flex items-center gap-1 text-xs text-ws-muted">
                      <Lock aria-hidden className="size-3" />
                      Protected
                      <span className="sr-only">: this admin’s role and access can’t be changed</span>
                    </span>
                  </span>
                ) : (
                  <div className="flex items-center gap-1 pl-9 sm:pl-0">
                    <RoleSelect email={email} role={role} onFeedback={setFeedback} />
                    <MemberActions
                      email={email}
                      role={role}
                      onRevoked={(message) => {
                        setFeedback({ tone: 'success', text: message });
                        requestAnimationFrame(() => list.current?.focus());
                      }}
                    />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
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
