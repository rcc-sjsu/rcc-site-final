import type { Metadata } from 'next';
import { InlineAlert } from '@/components/workspace/InlineAlert';
import AuthShell from '../../officers/AuthShell';
import SignInForm from './SignInForm';
import { emailDeliveryAvailable } from '@/lib/officers/auth-mail';

export const metadata: Metadata = { title: 'Officer sign-in | Responsible Computing Club', referrer: 'no-referrer' };

export default async function OfficerSignIn({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; reset?: string }>;
}) {
  const { error, reset } = await searchParams;
  const googleEnabled = Boolean(process.env.RCC_GOOGLE_CLIENT_ID && process.env.RCC_GOOGLE_CLIENT_SECRET);
  const emailDelivery = emailDeliveryAvailable();

  return (
    <AuthShell
      // with sign-in available, the form renders the h1 itself so it can follow the active mode
      title={process.env.RCC_DATABASE_URL ? undefined : 'Officer sign-in'}
      footer="Need access? Ask an RCC workspace admin to invite you."
    >
      {process.env.RCC_DATABASE_URL ? (
        <SignInForm
          googleEnabled={googleEnabled}
          emailDelivery={emailDelivery}
          error={Boolean(error)}
          linkReplaced={error === 'LINK_REPLACED'}
          reset={reset === '1'}
          resetDone={reset === 'done'}
        />
      ) : (
        <InlineAlert tone="warning" live={false} title="Sign-in is unavailable">
          The officer workspace isn’t connected on this deployment. Try again later.
        </InlineAlert>
      )}
    </AuthShell>
  );
}
