import { isOfficerEmail, normalizeOfficerEmail } from './email';

/**
 * The normalized email from a Google identity, if Google reports it verified and
 * it matches the email Better Auth mapped. Any domain is allowed: whether the
 * address may sign in is decided by the rcc_editors invitation list.
 */
export function verifiedGoogleOfficerEmail(profile: Record<string, unknown> | undefined, mappedEmail: unknown) {
  if (typeof profile?.email !== 'string' || typeof mappedEmail !== 'string' || profile.email_verified !== true) {
    return undefined;
  }

  const email = normalizeOfficerEmail(profile.email);
  if (!isOfficerEmail(email) || email !== normalizeOfficerEmail(mappedEmail)) return undefined;
  return email;
}

const GOOGLE_MAILBOX_DOMAINS = new Set(['gmail.com', 'googlemail.com']);

/**
 * Whether Google hosts this mailbox, so its `email_verified` proves current
 * ownership: a Gmail address, or a Google Workspace address whose `hd` claim
 * matches the email's domain. For any other domain Google only saw the
 * address verified at some point; a former holder of a reassigned mailbox
 * can keep a Google account that still reports it verified.
 */
export function isGoogleAuthoritativeEmail(profile: Record<string, unknown> | undefined, email: string) {
  const domain = email.slice(email.lastIndexOf('@') + 1).toLowerCase();
  if (GOOGLE_MAILBOX_DOMAINS.has(domain)) return true;
  return typeof profile?.hd === 'string' && profile.hd.toLowerCase() === domain;
}
