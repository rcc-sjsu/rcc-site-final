import { z } from 'zod';
import {
  canChangeMemberRole,
  isOfficerEmail,
  isProtectedAdminEmail,
  normalizeOfficerEmail,
  OFFICER_ROLES,
  type OfficerRole,
} from './email';
import { safeListingImageUrl } from './url';
import { DESCRIPTION_MAX_LENGTH } from './description';

export type FormResult = {
  message: string;
  success?: boolean;
  fieldErrors?: Record<string, string | undefined>;
  /** Set when the session is too old for a sensitive change; sign out and in again. */
  reauth?: true;
  /** A saved listing's id (new listings need it to open their page). */
  id?: number;
};

/**
 * Sessions older than this must sign in again before changing sign-in methods
 * or member access. Also Better Auth's `session.freshAge`.
 */
export const SENSITIVE_ACTION_MAX_SESSION_AGE_SECONDS = 10 * 60;

export const REAUTH_REQUIRED_RESULT: FormResult = {
  message: 'For your security, sign out and sign in again before changing how you sign in.',
  reauth: true,
};

/** Same rule for access management (invite, role change, removal). */
export const MEMBER_REAUTH_REQUIRED_RESULT: FormResult = {
  message: 'For your security, sign out and sign in again before changing member access.',
  reauth: true,
};

/**
 * Better Auth's freshAge rule: a session is fresh while less than `maxAgeSeconds`
 * have passed since it was created. Unknown or future creation times are not fresh.
 */
export function isSessionFresh(
  createdAt: Date | string | number | null | undefined,
  now = new Date(),
  maxAgeSeconds = SENSITIVE_ACTION_MAX_SESSION_AGE_SECONDS
) {
  if (createdAt === null || createdAt === undefined) return false;
  const created = new Date(createdAt).getTime();
  if (!Number.isFinite(created)) return false;
  const age = now.getTime() - created;
  return age >= -60_000 && age < maxAgeSeconds * 1000;
}

/**
 * A write failure whose message is safe to show to the officer. Throw it from
 * a write helper when the reason is known (for example, a migration that has
 * not been applied yet) instead of returning a bare `false`.
 */
export class OfficerWriteError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'OfficerWriteError';
  }
}

export const MIGRATION_REQUIRED_MESSAGE =
  'The officer database needs an update before this change can be saved. Ask a site admin to apply the latest officer migrations.';

const optionalDate = z.union([z.literal(''), z.iso.date().refine((date) => !date.startsWith('0000-'))]);

function listingText(maximum: number, minimum = 0) {
  return z
    .string()
    .transform((text) => text.replace(/\r\n?/g, '\n').trim())
    .pipe(
      z
        .string()
        .min(minimum)
        .max(maximum)
        .refine((text) => !text.includes(String.fromCharCode(0)), {
          message: 'Remove invalid characters and try again.',
        })
    );
}
const listingSchema = z
  .object({
    id: z.union([
      z.literal(''),
      z
        .string()
        .regex(/^[1-9]\d{0,9}$/)
        .refine((id) => Number(id) <= 2147483647),
    ]),
    kind: z.enum(['event', 'opportunity']),
    title: listingText(160, 1),
    description: listingText(DESCRIPTION_MAX_LENGTH),
    startDate: optionalDate,
    endDate: optionalDate,
    time: listingText(100),
    location: listingText(250),
    link: listingText(2000).pipe(z.union([z.literal(''), z.url({ protocol: /^https?$/ })])),
    imageUrl: listingText(2000).refine((url) => url === '' || Boolean(safeListingImageUrl(url)), {
      message: 'Upload the cover image again.',
    }),
    published: z.enum(['on', 'off']).transform((value) => value === 'on'),
  })
  .superRefine(({ kind, startDate, endDate }, context) => {
    if (kind !== 'event') return;
    if (!startDate) context.addIssue({ code: 'custom', path: ['startDate'], message: 'Enter a start date.' });
    if (startDate && endDate && endDate < startDate) {
      context.addIssue({ code: 'custom', path: ['endDate'], message: 'End date must be on or after the start date.' });
    }
  });

export function validateListingForm(form: FormData) {
  const parsed = listingSchema.safeParse({
    id: form.get('id'),
    kind: form.get('kind'),
    title: form.get('title'),
    description: form.get('description') ?? '',
    startDate: form.get('startDate') ?? '',
    endDate: form.get('endDate') ?? '',
    time: form.get('time') ?? '',
    location: form.get('location') ?? '',
    link: form.get('link') ?? '',
    imageUrl: form.get('imageUrl') ?? '',
    published: form.get('published'),
  });

  if (!parsed.success) {
    const labels: Record<string, string> = {
      title: 'Enter a title (up to 160 characters).',
      description: `Shorten the description to ${DESCRIPTION_MAX_LENGTH.toLocaleString('en-US')} characters or fewer.`,
      startDate: 'Enter a valid start date.',
      endDate: 'Enter a valid end date.',
      link: 'Enter an HTTP or HTTPS link of 2,000 characters or fewer.',
      imageUrl: 'Upload the cover image again.',
      time: 'Use 100 characters or fewer.',
      location: 'Use 250 characters or fewer.',
    };
    const fieldErrors: Record<string, string | undefined> = {};
    for (const issue of parsed.error.issues) {
      const field = String(issue.path[0]);
      if (!(field in fieldErrors)) {
        fieldErrors[field] =
          issue.code === 'custom' && issue.message !== 'Invalid input'
            ? issue.message
            : (labels[field] ?? 'Check this value.');
      }
    }
    const invalidMetadata = ['id', 'kind', 'published'].some((field) => field in fieldErrors);
    return {
      error: invalidMetadata
        ? { message: 'Refresh the dashboard and try again.' }
        : { message: 'Check the highlighted fields and try again.', fieldErrors },
    };
  }

  return { data: parsed.data };
}

/**
 * Converts listing form data into the column values written by writeListing.
 * Events keep their time and location; opportunities have no start date,
 * time, or location, and use `end_date` as the application deadline.
 */
export function listingValuesFromForm(data: NonNullable<ReturnType<typeof validateListingForm>['data']>) {
  const isEvent = data.kind === 'event';
  return {
    kind: data.kind,
    title: data.title,
    description: data.description,
    start_date: isEvent ? data.startDate || null : null,
    end_date: data.endDate || null,
    time_label: isEvent ? data.time : '',
    location: isEvent ? data.location : '',
    link: data.link,
    image_url: data.imageUrl,
    published: data.published,
  };
}

export type MemberOperation = 'invite' | 'revoke' | 'set-role';
export type MemberChange = {
  email: string;
  operation: MemberOperation;
  role: OfficerRole;
  /** set-role and revoke: the role the admin saw; the write is refused if it changed since */
  expectedRole?: OfficerRole;
};

/**
 * Validates an access-management submission for the signed-in admin. The
 * database write re-checks the admin role and protected accounts; this gives
 * specific feedback and blocks changes that would lock the admin out.
 */
export function validateMemberChange(
  form: FormData,
  actorEmail: string
): { data: MemberChange } | { error: FormResult } {
  const email = z.string().trim().toLowerCase().pipe(z.email().max(254)).safeParse(form.get('email'));
  if (!email.success) {
    return { error: { message: 'Check the email address.', fieldErrors: { email: 'Enter a valid email address.' } } };
  }

  const operation = form.get('operation');
  if (operation !== 'invite' && operation !== 'revoke' && operation !== 'set-role') {
    return { error: { message: 'Choose an access action.' } };
  }

  const roleInput = form.get('role');
  const roleParsed = z
    .enum(OFFICER_ROLES)
    .safeParse(operation === 'revoke' ? 'editor' : operation === 'invite' ? (roleInput ?? 'editor') : roleInput);
  if (!roleParsed.success) {
    return { error: { message: 'Choose a valid role.', fieldErrors: { role: 'Choose Admin or Editor.' } } };
  }
  const role = roleParsed.data;

  if (operation === 'invite' && !isOfficerEmail(email.data)) {
    return {
      error: {
        message: 'Check the email address.',
        fieldErrors: { email: 'Enter a valid email address.' },
      },
    };
  }

  if (operation === 'revoke' && isProtectedAdminEmail(email.data)) {
    return { error: { message: 'Protected admin accounts cannot be removed.' } };
  }

  if (operation !== 'revoke' && !canChangeMemberRole(email.data, role).allowed) {
    return { error: { message: 'Protected admin accounts must remain Admin.' } };
  }

  if (email.data === normalizeOfficerEmail(actorEmail)) {
    if (operation === 'revoke') {
      return { error: { message: 'You can’t revoke your own access. Ask another admin.' } };
    }
    if (operation === 'set-role' && role !== 'admin') {
      return { error: { message: 'You can’t remove your own admin role. Ask another admin.' } };
    }
  }

  if (operation === 'set-role' || operation === 'revoke') {
    const expected = z.enum(OFFICER_ROLES).safeParse(form.get('expectedRole'));
    if (!expected.success) return { error: { message: 'Refresh the page and try again.' } };
    return { data: { email: email.data, operation, role, expectedRole: expected.data } };
  }

  return { data: { email: email.data, operation, role } };
}

/** The PostgreSQL SQLSTATE of a driver error, also when wrapped by Drizzle. */
export function databaseErrorCode(error: unknown): string | undefined {
  let current: unknown = error;
  for (let depth = 0; depth < 5 && current && typeof current === 'object'; depth += 1) {
    const code = (current as { code?: unknown }).code;
    if (typeof code === 'string' && /^[0-9A-Z]{5}$/.test(code)) return code;
    current = (current as { cause?: unknown }).cause;
  }
  return undefined;
}

// insufficient_privilege, undefined_column, undefined_table, check_violation:
// the runtime role is missing a grant or constraint from an unapplied
// migration (validation runs before every write).
const SCHEMA_OUT_OF_DATE_CODES = new Set(['42501', '42703', '42P01', '23514']);
const CONFLICT_CODES = new Set(['40001', '40P01', '55P03']);

export async function persistOfficerForm(
  write: () => Promise<boolean>,
  context: 'listing' | 'editor access'
): Promise<FormResult | undefined> {
  try {
    if (await write()) return;
  } catch (error) {
    if (error instanceof OfficerWriteError) return { message: error.message };

    // Driver errors can contain SQL parameters from the submission. Log only
    // the SQLSTATE so operators can tell a missing migration from an outage.
    const code = databaseErrorCode(error);
    console.error(`Officer ${context} write failed${code ? ` (${code})` : ''}.`);
    if (code && SCHEMA_OUT_OF_DATE_CODES.has(code)) return { message: MIGRATION_REQUIRED_MESSAGE };
    if (code === '23505' && context === 'editor access') return { message: 'This email already has access.' };
    if (code && CONFLICT_CODES.has(code)) {
      return { message: 'Someone else saved a change at the same time. Refresh the dashboard and try again.' };
    }
    return { message: 'Unable to save right now. Try again in a moment.' };
  }

  return {
    message:
      context === 'listing'
        ? 'Unable to save this listing. Refresh the dashboard and try again.'
        : 'Unable to change access for this email.',
  };
}
