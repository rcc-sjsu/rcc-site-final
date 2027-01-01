'use server';

import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { after } from 'next/server';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { getOfficerAuth } from '@/lib/officers/auth';
import { emailDeliveryAvailable } from '@/lib/officers/auth-mail';
import { canEditListings } from '@/lib/officers/email';
import { getOfficerAccess } from '@/lib/officers/access';
import {
  isSessionFresh,
  listingValuesFromForm,
  MEMBER_REAUTH_REQUIRED_RESULT,
  REAUTH_REQUIRED_RESULT,
  persistOfficerForm,
  validateListingForm,
  validateMemberChange,
  type FormResult,
} from '@/lib/officers/form-actions';
import { deleteListingImage } from '@/lib/officers/storage';
import { disconnectSignInMethod, removeListing, writeListing, changeEditorAccess } from '@/lib/officers/writes';

export type { FormResult } from '@/lib/officers/form-actions';

const ACCESS_UNAVAILABLE: FormResult = { message: 'Could not verify your access. Refresh the page and try again.' };

/**
 * The signed-in officer, or a FormResult when access cannot be checked.
 * Redirects to sign-in when the session is gone or access was revoked; the
 * redirect stays outside the try so Next.js can handle it.
 */
type OfficerAccess = NonNullable<Awaited<ReturnType<typeof getOfficerAccess>>>;

async function actionAccess(): Promise<{ error: FormResult } | { access: OfficerAccess }> {
  let access: OfficerAccess | null;
  try {
    access = await getOfficerAccess();
  } catch {
    return { error: ACCESS_UNAVAILABLE };
  }
  if (!access) redirect('/dashboard/sign-in');
  return { access };
}

function revalidateListingPages() {
  revalidatePath('/dashboard');
  revalidatePath('/events');
  revalidatePath('/');
  revalidatePath('/opportunities');
}

/** Ends the officer's other sessions after a sign-in method change. Best effort. */
async function revokeOtherOfficerSessions(requestHeaders: Headers) {
  try {
    await getOfficerAuth().api.revokeOtherSessions({ headers: requestHeaders });
  } catch {
    console.error('Revoking other officer sessions failed.');
  }
}

function scheduleImageCleanup(url: string) {
  after(() => deleteListingImage(url));
}

export async function saveListing(_: FormResult, form: FormData): Promise<FormResult> {
  const checked = await actionAccess();
  if ('error' in checked) return checked.error;
  const { access } = checked;
  if (!canEditListings(access.role)) return { message: 'Visitors have read-only access.' };
  const parsed = validateListingForm(form);
  if (parsed.error) return parsed.error;

  const { id, published } = parsed.data;
  const failure = await persistOfficerForm(
    () =>
      writeListing(access.email, id ? Number(id) : null, listingValuesFromForm(parsed.data), {
        onImageReleased: scheduleImageCleanup,
      }),
    'listing'
  );
  if (failure) return failure;

  revalidateListingPages();
  const message = published ? (id ? 'Published changes saved.' : 'Published.') : 'Saved as a draft.';
  return { message, success: true };
}

const listingIdSchema = z
  .string()
  .regex(/^[1-9]\d{0,9}$/)
  .refine((id) => Number(id) <= 2147483647);

export async function deleteListing(_: FormResult, form: FormData): Promise<FormResult> {
  const checked = await actionAccess();
  if ('error' in checked) return checked.error;
  const { access } = checked;
  if (!canEditListings(access.role)) return { message: 'Visitors have read-only access.' };

  const id = listingIdSchema.safeParse(form.get('id'));
  const kind = z.enum(['event', 'opportunity']).safeParse(form.get('kind'));
  if (!id.success || !kind.success) return { message: 'Refresh the dashboard and try again.' };

  const failure = await persistOfficerForm(
    () => removeListing(access.email, Number(id.data), kind.data, { onImageReleased: scheduleImageCleanup }),
    'listing'
  );
  if (failure) return failure;

  revalidateListingPages();
  return { message: kind.data === 'event' ? 'Event deleted.' : 'Opportunity deleted.', success: true };
}

/**
 * Emails a new member Better Auth's one-time setup link (magic link plugin),
 * rendered with the invitation template and sent through Resend. Returns
 * whether email delivery is configured; delivery itself runs after the
 * response and never reports per-recipient details.
 */
async function sendInvitation(email: string) {
  if (!emailDeliveryAvailable()) return false;
  try {
    await getOfficerAuth().api.signInMagicLink({
      body: { email, callbackURL: '/dashboard/set-password' },
      headers: await headers(),
    });
    return true;
  } catch {
    console.error('Officer invitation email could not be queued.');
    return false;
  }
}

export async function updateEditor(_: FormResult, form: FormData): Promise<FormResult> {
  const checked = await actionAccess();
  if ('error' in checked) return checked.error;
  const { access } = checked;
  if (access.role !== 'admin') return { message: 'Only admins can manage access.' };

  const change = validateMemberChange(form, access.email);
  if ('error' in change) return change.error;
  // Granting, changing and removing access all need a recent sign-in, so a
  // stolen or long-lived session can't hand out admin rights.
  if (!isSessionFresh(access.sessionCreatedAt)) return MEMBER_REAUTH_REQUIRED_RESULT;
  const { email, operation, role, expectedRole } = change.data;

  const failure = await persistOfficerForm(
    () => changeEditorAccess(access.email, email, operation, role, expectedRole),
    'editor access'
  );
  if (failure) return failure;

  revalidatePath('/dashboard');
  const roleLabel = role.charAt(0).toUpperCase() + role.slice(1);
  const emailed = operation === 'invite' && (await sendInvitation(email));
  return {
    message:
      operation === 'invite'
        ? emailed
          ? `Access granted as ${roleLabel}. A setup email was requested for ${email}. If it doesn’t arrive, they can choose “First time? Set up a password” on the sign-in page.`
          : `Access granted as ${roleLabel}. Share the officer sign-in link with the member.`
        : operation === 'set-role'
          ? `Role updated to ${roleLabel} for ${email}.`
          : 'Access revoked.',
    success: true,
  };
}

export async function setOfficerPassword(_: FormResult, form: FormData): Promise<FormResult> {
  const checked = await actionAccess();
  if ('error' in checked) return checked.error;
  if (!isSessionFresh(checked.access.sessionCreatedAt)) return REAUTH_REQUIRED_RESULT;
  const password = z.string().min(12).max(128).safeParse(form.get('password'));
  if (!password.success)
    return { message: 'Check your password.', fieldErrors: { password: 'Use 12 to 128 characters.' } };

  const requestHeaders = await headers();
  try {
    await getOfficerAuth().api.setPassword({ headers: requestHeaders, body: { newPassword: password.data } });
  } catch {
    return { message: 'Could not set a password. If you already have one, use Forgot password on the sign-in page.' };
  }
  await revokeOtherOfficerSessions(requestHeaders);

  revalidatePath('/dashboard');
  redirect('/dashboard?view=account&updated=password');
}

export async function disconnectOfficerMethod(_: FormResult, form: FormData): Promise<FormResult> {
  const checked = await actionAccess();
  if ('error' in checked) return checked.error;
  const { access } = checked;
  const parsed = z.enum(['google', 'password']).safeParse(form.get('method'));
  if (!parsed.success) return { message: 'Choose a valid sign-in method.' };
  if (!isSessionFresh(access.sessionCreatedAt)) return REAUTH_REQUIRED_RESULT;

  let outcome: Awaited<ReturnType<typeof disconnectSignInMethod>>;
  try {
    outcome = await disconnectSignInMethod(access.id, parsed.data);
  } catch {
    console.error('Officer sign-in method disconnect failed.');
    return { message: 'Unable to disconnect right now. Try again in a moment.' };
  }

  if (!outcome.ok) {
    return {
      message:
        outcome.reason === 'last_method'
          ? 'Keep at least one sign-in method connected.'
          : 'That sign-in method is not currently connected.',
    };
  }

  await revokeOtherOfficerSessions(await headers());
  revalidatePath('/dashboard');
  redirect(`/dashboard?view=account&disconnected=${parsed.data}`);
}
