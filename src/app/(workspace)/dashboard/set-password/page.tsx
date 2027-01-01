import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { KeyRound } from 'lucide-react';
import { requireOfficerAccess } from '@/lib/officers/access';
import { officerSignInMethods } from '@/lib/officers/methods';
import AuthShell from '../../officers/AuthShell';
import { PasswordForm } from '../../officers/OfficerForms';

export const metadata: Metadata = { title: 'Set up a password | Responsible Computing Club' };

export default async function SetPasswordPage() {
  const access = await requireOfficerAccess();
  if ((await officerSignInMethods(access.id)).password) redirect('/dashboard?view=account');

  return (
    <AuthShell
      title="Set up a password"
      back={{ href: '/dashboard?view=account', label: 'Account' }}
      icon={
        <span className="flex size-9 items-center justify-center rounded-[var(--ws-radius)] border border-ws-border bg-ws-accent-subtle text-ws-accent">
          <KeyRound aria-hidden className="size-[18px]" />
        </span>
      }
      description={
        <>
          You’ll use it to sign in as <span className="font-medium break-all text-ws-text">{access.email}</span>.
        </>
      }
    >
      <PasswordForm />
    </AuthShell>
  );
}
