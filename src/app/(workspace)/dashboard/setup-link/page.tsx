import { dashboardPath } from '@/lib/officers/dashboard-url';
import type { Metadata } from 'next';
import { InlineAlert } from '@/components/workspace/InlineAlert';
import AuthShell from '../../officers/AuthShell';
import SetupLinkForm from './SetupLinkForm';

export const metadata: Metadata = {
  title: 'Set up email sign-in | Responsible Computing Club',
  referrer: 'no-referrer',
};

export default function SetupLinkPage() {
  return (
    <AuthShell title="Set up email sign-in" back={{ href: dashboardPath('/sign-in'), label: 'Sign-in' }}>
      {process.env.RCC_DATABASE_URL ? (
        <SetupLinkForm />
      ) : (
        <InlineAlert tone="warning" live={false} title="Sign-in is unavailable">
          The officer workspace isn’t connected on this deployment. Try again later.
        </InlineAlert>
      )}
    </AuthShell>
  );
}
