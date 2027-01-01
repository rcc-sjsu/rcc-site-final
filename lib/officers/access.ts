import { cache } from 'react';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { getOfficerAuth } from './auth';
import { editorRole } from './db';
import { normalizeOfficerEmail } from './email';

export const getOfficerAccess = cache(async function getOfficerAccess() {
  if (!process.env.RCC_DATABASE_URL) return null;

  const requestHeaders = await headers();
  try {
    const session = await getOfficerAuth().api.getSession({ headers: requestHeaders });
    if (!session?.user.emailVerified) return null;

    const role = await editorRole(session.user.email);
    return role
      ? {
          id: session.user.id,
          email: normalizeOfficerEmail(session.user.email),
          name: session.user.name,
          image: session.user.image,
          role,
          sessionCreatedAt: session.session.createdAt,
        }
      : null;
  } catch {
    // Session and invitation queries can carry private values in driver errors.
    throw new Error('Could not check officer access.');
  }
});

export async function requireOfficerAccess() {
  const access = await getOfficerAccess();
  if (!access) redirect('/dashboard/sign-in');
  return access;
}
