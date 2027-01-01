export const OFFICER_ROLES = ['admin', 'editor', 'visitor'] as const;
export type OfficerRole = (typeof OFFICER_ROLES)[number];

export const PROTECTED_ADMIN_EMAILS = ['om.shah@sjsu.edu', 'rcc.sjsu@gmail.com'] as const;

export function normalizeOfficerEmail(email: string) {
  return email.trim().toLowerCase();
}

/**
 * A well-formed address (same shape as the rcc_editors_valid_email constraint,
 * migration 15). Any domain is accepted: access comes only from an admin adding
 * the address to rcc_editors, never from the domain itself.
 */
export function isOfficerEmail(email: string) {
  const normalized = normalizeOfficerEmail(email);
  return (
    normalized.length <= 254 && /^[^@\s\x00-\x1f\x7f]+@[^@\s\x00-\x1f\x7f]+\.[^@\s\x00-\x1f\x7f.]+$/.test(normalized)
  );
}

export function isProtectedAdminEmail(email: string) {
  return (PROTECTED_ADMIN_EMAILS as readonly string[]).includes(normalizeOfficerEmail(email));
}

export function canEditListings(role: OfficerRole) {
  return role === 'admin' || role === 'editor';
}

export function canChangeMemberRole(targetEmail: string, nextRole: OfficerRole) {
  if (isProtectedAdminEmail(targetEmail) && nextRole !== 'admin') {
    return { allowed: false as const, reason: 'protected_admin' as const };
  }
  return { allowed: true as const };
}
