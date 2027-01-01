import { type EmailOtpType } from '@supabase/supabase-js';
import { type NextRequest } from 'next/server';

import { safeInternalRedirect } from '@/lib/officers/url';
import { createClient } from '@/lib/supabase/server';
import { redirect } from 'next/navigation';

const EMAIL_OTP_TYPES: readonly EmailOtpType[] = ['signup', 'invite', 'magiclink', 'recovery', 'email_change', 'email'];

function emailOtpType(value: string | null): EmailOtpType | null {
  return EMAIL_OTP_TYPES.find((type) => type === value) ?? null;
}

// Handles Email Verification
export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const token_hash = searchParams.get('token_hash');
  const type = emailOtpType(searchParams.get('type'));
  const next = safeInternalRedirect(searchParams.get('next'), '/');
  const configured = Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY);

  let verified = false;
  if (configured && token_hash && type) {
    try {
      const supabase = await createClient();
      const { error } = await supabase.auth.verifyOtp({ type, token_hash });
      verified = !error;
    } catch {
      // Network or configuration failure; show the generic error page.
      console.error('Email confirmation could not be verified.');
    }
  }

  // redirect user to specified redirect URL or root of app, or to an error page with some instructions
  redirect(verified ? next : '/error');
}
