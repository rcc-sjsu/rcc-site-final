import { dashboardPath } from './dashboard-url';
import { cache } from 'react';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { getOfficerAuth } from './auth';
import { editorRole } from './db';
import { normalizeOfficerEmail } from './email';
import { officerSignInMethods } from './methods';

/**
 * The signed-in, invited officer, whether or not they have finished setup.
 * A setup (invitation) link signs the officer in before they have a password
 * or Google connected; until they add one, `enrolled` is false and only the
 * finish-setup page may use this session.
 */
export const getOfficerSession = cache(async function getOfficerSession() {
  if (!process.env.RCC_DATABASE_URL) return null;

  const requestHeaders = await headers();
  try {
    const session = await getOfficerAuth().api.getSession({ headers: requestHeaders });
    if (!session?.user.emailVerified) return null;

    const [role, methods] = await Promise.all([editorRole(session.user.email), officerSignInMethods(session.user.id)]);
    return role
      ? {
          id: session.user.id,
          email: normalizeOfficerEmail(session.user.email),
          name: session.user.name,
          image: session.user.image,
          role,
          sessionCreatedAt: session.session.createdAt,
          methods,
          enrolled: methods.google || methods.password,
        }
      : null;
  } catch {
    // Session and invitation queries can carry private values in driver errors.
    throw new Error('Could not check officer access.');
  }
});

/**
 * The signed-in officer with workspace access: invited, verified, and with at
 * least one sign-in method of their own. Null otherwise, so every caller that
 * reads or writes workspace data refuses a setup-only session by default.
 */
export const getOfficerAccess = cache(async function getOfficerAccess() {
  const session = await getOfficerSession();
  return session?.enrolled ? session : null;
});

/** Where an officer who hasn't chosen a sign-in method yet finishes setup. */
export const FINISH_SETUP_PATH = dashboardPath('/set-password');

export async function requireOfficerAccess() {
  const session = await getOfficerSession();
  if (!session) redirect(dashboardPath('/sign-in'));
  if (!session.enrolled) redirect(FINISH_SETUP_PATH);
  return session;
}
