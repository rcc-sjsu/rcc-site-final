import Link from 'next/link';
import { KeyRound, Lock } from 'lucide-react';
import OfficerAvatar from '@/components/OfficerAvatar';
import { Badge } from '@/components/ui/badge';
import { LinkButton } from '@/components/ui/button';
import { EmptyState } from '@/components/workspace/EmptyState';
import { InlineAlert } from '@/components/workspace/InlineAlert';
import { PageHeader } from '@/components/workspace/PageHeader';
import { Panel, PanelHeader, SettingsRow } from '@/components/workspace/Panel';
import { emailDeliveryAvailable } from '@/lib/officers/auth-mail';
import type { OfficerRole } from '@/lib/officers/email';
import type { OfficerMember } from '@/lib/officers/members';
import type { SignInMethods } from '@/lib/officers/methods';
import ConnectGoogle from '../officers/ConnectGoogle';
import DisconnectMethod from '../officers/DisconnectMethod';
import ResetPasswordDialog from '../officers/ResetPasswordDialog';
import DismissibleNotice from './DismissibleNotice';
import EditorList from './EditorList';
import SignOutButton from './SignOutButton';

const roleLabel = (role: OfficerRole) => role.charAt(0).toUpperCase() + role.slice(1);

export function AccessDenied({ role }: { role: OfficerRole }) {
  return (
    <>
      <PageHeader title="Members" />
      <Panel>
        <EmptyState
          icon={Lock}
          title="Only admins can manage members"
          description={
            <>
              You’re signed in as {role === 'editor' ? 'an' : 'a'}{' '}
              <strong className="font-medium">{roleLabel(role)}</strong>. Ask a workspace admin if you need to invite
              officers or change roles.
            </>
          }
          action={
            <LinkButton href="/dashboard" variant="ws-secondary" size="ws">
              Back to events
            </LinkButton>
          }
        />
      </Panel>
    </>
  );
}

export function AccountView({
  email,
  name,
  image,
  methods,
  role,
  googleEnabled,
  emailDelivery,
  accountError,
  passwordUpdated,
  googleConnected,
  disconnectedMethod,
}: {
  email: string;
  name: string;
  image?: string | null;
  methods: SignInMethods;
  role: OfficerRole;
  googleEnabled: boolean;
  emailDelivery: boolean;
  accountError: boolean;
  passwordUpdated: boolean;
  googleConnected: boolean;
  disconnectedMethod?: 'google' | 'password';
}) {
  const canDisconnect = methods.google && methods.password;
  const successNotice =
    passwordUpdated && methods.password
      ? 'Your password has been saved.'
      : googleConnected && methods.google
        ? 'Google sign-in is now connected to your account.'
        : disconnectedMethod === 'google' && !methods.google
          ? 'Google sign-in has been disconnected.'
          : disconnectedMethod === 'password' && !methods.password
            ? 'Email and password sign-in has been removed.'
            : null;
  const lastMethodNote = 'This is your only sign-in method, so it can’t be removed. Connect another method first.';

  return (
    <div className="max-w-3xl">
      <PageHeader title="Account" description="Your profile and the ways you can sign in to the workspace." />

      {successNotice && (
        <DismissibleNotice tone="success" clearParams={['updated', 'connected', 'disconnected']} className="mb-4">
          {successNotice}
        </DismissibleNotice>
      )}
      {accountError && !methods.google && (
        <DismissibleNotice tone="error" clearParams={['accountError']} className="mb-4">
          Couldn’t connect Google. Choose the Google account that uses {email}.
        </DismissibleNotice>
      )}

      <div className="grid gap-6">
        <Panel aria-labelledby="profile-heading">
          <h2 id="profile-heading" className="sr-only">
            Profile
          </h2>
          <div className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:p-5">
            <div className="flex min-w-0 flex-1 items-center gap-3.5">
              <OfficerAvatar email={email} name={name} image={image} size="lg" />
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="truncate text-sm font-semibold text-ws-text">{name?.trim() || email}</p>
                  <Badge variant={role === 'admin' ? 'ws-accent' : 'ws-neutral'}>{roleLabel(role)}</Badge>
                </div>
                {name?.trim() && <p className="truncate text-[13px] text-ws-muted">{email}</p>}
              </div>
            </div>
            <SignOutButton />
          </div>
          {role === 'visitor' && (
            <InlineAlert tone="locked" live={false} flush className="border-t border-b-0">
              Visitors can view listings but can’t make changes. Ask a workspace admin to upgrade your role.
            </InlineAlert>
          )}
        </Panel>

        <Panel aria-labelledby="methods-heading">
          <PanelHeader
            id="methods-heading"
            title="Sign-in methods"
            description="Keep at least one method connected so you can always get back in."
          />
          <div className="divide-y divide-ws-border">
            <SettingsRow
              label="Google"
              status={
                <Badge variant={methods.google ? 'ws-success' : 'ws-neutral'}>
                  {methods.google ? 'Connected' : 'Not connected'}
                </Badge>
              }
              description={
                methods.google && !canDisconnect ? (
                  <span id="google-locked">{lastMethodNote}</span>
                ) : methods.google ? (
                  'Sign in with your invited Google account.'
                ) : googleEnabled ? (
                  'Connect the Google account that uses your invited email.'
                ) : (
                  'Google sign-in isn’t set up on this deployment.'
                )
              }
            >
              {methods.google ? (
                <DisconnectMethod method="google" disabled={!canDisconnect} describedBy="google-locked" />
              ) : googleEnabled ? (
                <ConnectGoogle />
              ) : null}
            </SettingsRow>
            <SettingsRow
              label="Email and password"
              status={
                <Badge variant={methods.password ? 'ws-success' : 'ws-neutral'}>
                  {methods.password ? 'Set up' : 'Not set up'}
                </Badge>
              }
              description={
                methods.password && !canDisconnect ? (
                  <span id="password-locked">{lastMethodNote}</span>
                ) : methods.password ? (
                  'A backup way to sign in if Google isn’t available.'
                ) : (
                  'Add a password as a backup sign-in method.'
                )
              }
            >
              {methods.password ? (
                <>
                  <ResetPasswordDialog email={email} emailDelivery={emailDelivery} />
                  <DisconnectMethod method="password" disabled={!canDisconnect} describedBy="password-locked" />
                </>
              ) : (
                <LinkButton href="/dashboard/set-password" variant="ws-secondary" size="ws-sm">
                  <KeyRound aria-hidden /> Set up password
                </LinkButton>
              )}
            </SettingsRow>
          </div>
        </Panel>
      </div>
    </div>
  );
}

export function MembersView({ editors, currentEmail }: { editors: OfficerMember[]; currentEmail: string }) {
  return (
    <div className="max-w-3xl">
      <PageHeader
        title="Members"
        count={editors.length}
        countLabel={editors.length === 1 ? 'member' : 'members'}
        description="Invite officers and choose what they can do. Admins manage members; Editors publish listings; Visitors can only view."
      />
      <Panel aria-labelledby="invite-heading">
        <EditorList
          editors={editors}
          currentEmail={currentEmail}
          inviteIntro={
            <p className="mt-0.5 text-xs leading-4 text-ws-muted">
              {emailDeliveryAvailable()
                ? 'They get an email with a one-time link to set up their sign-in. You can also share the '
                : 'After inviting, share the '}
              <Link
                href="/dashboard/sign-in"
                className="font-medium text-ws-accent underline underline-offset-2 hover:text-ws-accent-hover"
              >
                officer sign-in page
              </Link>{' '}
              with them.
            </p>
          }
        />
      </Panel>
    </div>
  );
}
