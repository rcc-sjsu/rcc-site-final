'use server';

import { dashboardPath } from '@/lib/officers/dashboard-url';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { after } from 'next/server';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { getOfficerAuth } from '@/lib/officers/auth';
import { emailDeliveryAvailable } from '@/lib/officers/auth-mail';
import { canEditListings } from '@/lib/officers/email';
import { FINISH_SETUP_PATH, getOfficerSession } from '@/lib/officers/access';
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
import { invitationResendStatus } from '@/lib/officers/members';
import { changeEditorAccess, disconnectSignInMethod, removeListing, writeListing } from '@/lib/officers/writes';

export type { FormResult } from '@/lib/officers/form-actions';

const ACCESS_UNAVAILABLE: FormResult = { message: 'Could not verify your access. Refresh the page and try again.' };

/**
 * The signed-in officer, or a FormResult when access cannot be checked.
 * Redirects to sign-in when the session is gone or access was revoked; the
 * redirect stays outside the try so Next.js can handle it.
 */
type OfficerAccess = NonNullable<Awaited<ReturnType<typeof getOfficerSession>>>;

/**
 * A session from a setup link that hasn't chosen a sign-in method yet is sent
 * back to finish setup; only `setOfficerPassword` accepts it
 * (`allowUnenrolled`).
 */
async function actionAccess({ allowUnenrolled = false } = {}): Promise<
  { error: FormResult } | { access: OfficerAccess }
> {
  let access: OfficerAccess | null;
  try {
    access = await getOfficerSession();
  } catch {
    return { error: ACCESS_UNAVAILABLE };
  }
  if (!access) redirect(dashboardPath('/sign-in'));
  if (!access.enrolled && !allowUnenrolled) redirect(FINISH_SETUP_PATH);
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
  if (!canEditListings(access.role)) return { message: 'You don’t have permission to edit.' };
  const parsed = validateListingForm(form);
  if (parsed.error) return parsed.error;

  const { id, published } = parsed.data;
  let savedId: number | undefined;
  const failure = await persistOfficerForm(
    () =>
      writeListing(access.email, id ? Number(id) : null, listingValuesFromForm(parsed.data), {
        onImageReleased: scheduleImageCleanup,
        onSaved: (saved) => (savedId = saved),
      }),
    'listing'
  );
  if (failure) return failure;

  revalidateListingPages();
  const message = published ? (id ? 'Published changes saved.' : 'Published.') : 'Saved as a draft.';
  return { message, success: true, id: savedId };
}

const listingIdSchema = z
  .string()
  .regex(/^[1-9]\d{0,9}$/)
  .refine((id) => Number(id) <= 2147483647);

export async function deleteListing(_: FormResult, form: FormData): Promise<FormResult> {
  const checked = await actionAccess();
  if ('error' in checked) return checked.error;
  const { access } = checked;
  if (!canEditListings(access.role)) return { message: 'You don’t have permission to edit.' };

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
      // `invite` (accepted only from server calls, see auth.ts) gives the
      // link the longer invitation lifetime and retires earlier ones.
      body: { email, callbackURL: FINISH_SETUP_PATH, metadata: { invite: true } },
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
          ? `Access granted as ${roleLabel}. An invitation was emailed to ${email}; its link expires in 7 days. If it doesn’t arrive, choose Resend invite from their row.`
          : `Access granted as ${roleLabel}. Share the officer sign-in link with the member.`
        : operation === 'set-role'
          ? `Role updated to ${roleLabel} for ${email}.`
          : 'Access revoked.',
    success: true,
  };
}

/**
 * Emails a pending member a fresh invitation link. Only for members who have
 * no sign-in method yet; the new link replaces any earlier one.
 */
export async function resendInvitation(_: FormResult, form: FormData): Promise<FormResult> {
  const checked = await actionAccess();
  if ('error' in checked) return checked.error;
  const { access } = checked;
  if (access.role !== 'admin') return { message: 'Only admins can manage access.' };
  if (!isSessionFresh(access.sessionCreatedAt)) return MEMBER_REAUTH_REQUIRED_RESULT;

  const email = z.string().trim().toLowerCase().pipe(z.email().max(254)).safeParse(form.get('email'));
  if (!email.success) return { message: 'Refresh the page and try again.' };
  if (!emailDeliveryAvailable()) {
    return { message: 'Email isn’t configured on this deployment. Share the officer sign-in link with the member.' };
  }

  let status: Awaited<ReturnType<typeof invitationResendStatus>>;
  try {
    status = await invitationResendStatus(email.data);
  } catch {
    console.error('Officer invitation status check failed.');
    return { message: 'Unable to resend right now. Try again in a moment.' };
  }
  if (status === 'not_invited') return { message: 'This email no longer has access. Refresh the page.' };
  if (status === 'enrolled') return { message: `${email.data} has already set up their account.` };
  if (status === 'cooldown') return { message: 'An email was just sent to this address. Try again in a minute.' };

  if (!(await sendInvitation(email.data))) return { message: 'Unable to resend right now. Try again in a moment.' };
  revalidatePath('/dashboard');
  return { message: `A new invitation was sent to ${email.data}. Earlier links no longer work.`, success: true };
}

export async function setOfficerPassword(_: FormResult, form: FormData): Promise<FormResult> {
  const checked = await actionAccess({ allowUnenrolled: true });
  if ('error' in checked) return checked.error;
  if (!isSessionFresh(checked.access.sessionCreatedAt)) {
    return checked.access.enrolled
      ? REAUTH_REQUIRED_RESULT
      : {
          message:
            'This setup session has expired. Sign in again, then choose “First time? Set up your account” to get a new link.',
          reauth: true,
        };
  }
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
  redirect(dashboardPath('?view=account&updated=password'));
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
  redirect(dashboardPath(`?view=account&disconnected=${parsed.data}`));
}
