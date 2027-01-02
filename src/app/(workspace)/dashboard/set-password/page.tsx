import { dashboardPath } from '@/lib/officers/dashboard-url';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { KeyRound } from 'lucide-react';
import { InlineAlert } from '@/components/workspace/InlineAlert';
import { getOfficerSession } from '@/lib/officers/access';
import { isSessionFresh } from '@/lib/officers/form-actions';
import AuthShell from '../../officers/AuthShell';
import ConnectGoogle from '../../officers/ConnectGoogle';
import { PasswordForm } from '../../officers/OfficerForms';
import ReauthAlert from '../../officers/ReauthAlert';
import SignOutButton from '../SignOutButton';

export const metadata: Metadata = {
  title: 'Set up your sign-in | Responsible Computing Club',
  referrer: 'no-referrer',
};

const keyIcon = (
  <span className="flex size-9 items-center justify-center rounded-[var(--ws-radius)] border border-ws-border bg-ws-accent-subtle text-ws-accent">
    <KeyRound aria-hidden className="size-[18px]" />
  </span>
);

export default async function SetPasswordPage({ searchParams }: { searchParams: Promise<{ googleError?: string }> }) {
  const [session, { googleError }] = await Promise.all([getOfficerSession(), searchParams]);
  if (!session) redirect(dashboardPath('/sign-in'));
  if (session.methods.password) redirect(dashboardPath('?view=account'));

  const email = <span className="font-medium break-all text-ws-text">{session.email}</span>;

  // Already set up with Google: adding a password from Account.
  if (session.enrolled) {
    return (
      <AuthShell
        title="Set up a password"
        back={{ href: dashboardPath('?view=account'), label: 'Account' }}
        icon={keyIcon}
        description={<>You’ll use it to sign in as {email}.</>}
      >
        <PasswordForm />
      </AuthShell>
    );
  }

  // Signed in by an invitation or setup link, with no sign-in method yet.
  // The workspace stays closed until they add one; the only way out is
  // signing out.
  const googleEnabled = Boolean(process.env.RCC_GOOGLE_CLIENT_ID && process.env.RCC_GOOGLE_CLIENT_SECRET);
  const fresh = isSessionFresh(session.sessionCreatedAt);

  return (
    <AuthShell
      title="Finish setting up your account"
      headerAction={<SignOutButton />}
      icon={keyIcon}
      description={
        <>
          Choose how you’ll sign in as {email}. You need a password{googleEnabled ? ' or Google' : ''} before you can
          open the workspace.
        </>
      }
      footer="Want to finish later? Sign out. Your link has been used, so get a new one from “First time? Set up your account” on the sign-in page, or ask an admin to resend your invite."
    >
      {!fresh ? (
        <ReauthAlert message="This setup session has expired. Sign in again, then choose “First time? Set up your account” to get a new link." />
      ) : (
        <div className="grid gap-4">
          {googleError && (
            <InlineAlert tone="error" size="sm">
              That Google account couldn’t be connected. Use the Google account for {session.email}, or choose a
              password below.
            </InlineAlert>
          )}
          {googleEnabled && (
            <>
              <ConnectGoogle
                block
                label="Continue with Google"
                callbackURL={dashboardPath('?view=account&connected=google')}
                errorCallbackURL={dashboardPath('/set-password?googleError=1')}
              />
              <div className="flex items-center gap-3 text-xs text-ws-muted">
                <span aria-hidden className="h-px flex-1 bg-ws-border" />
                <span>or choose a password</span>
                <span aria-hidden className="h-px flex-1 bg-ws-border" />
              </div>
            </>
          )}
          <PasswordForm />
        </div>
      )}
    </AuthShell>
  );
}
