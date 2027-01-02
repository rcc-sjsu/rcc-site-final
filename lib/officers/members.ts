import { and, eq, gt, like, sql } from 'drizzle-orm';
import { emailCooldownKey } from './auth-mail';
import { officerDatabase } from './db';
import { normalizeOfficerEmail, type OfficerRole } from './email';
import { accounts, editors, emailCooldowns, users, verifications } from './schema';
import { safeHttpsUrl } from './url';

export type OfficerMember = {
  email: string;
  role: OfficerRole;
  /** Display name from the member's account, or null before first sign-in. */
  name: string | null;
  /** HTTPS avatar URL from the member's account (e.g. Google), or null. */
  image: string | null;
  /** 'active' once the member has a password or Google connected; 'invited' until then. */
  status: 'invited' | 'active';
  /** Invited members: when their newest setup link expires (ISO time), or null if none is outstanding. */
  linkExpiresAt: string | null;
};

export function toOfficerMember(
  row: {
    email: string;
    role: OfficerRole;
    enrolled: boolean;
    name: string | null;
    image: string | null;
  },
  linkExpiresAt: Date | null = null
): OfficerMember {
  const active = Boolean(row.enrolled);
  return {
    email: row.email,
    role: row.role,
    name: row.name?.trim() || null,
    image: safeHttpsUrl(row.image),
    status: active ? 'active' : 'invited',
    linkExpiresAt: active || !linkExpiresAt ? null : linkExpiresAt.toISOString(),
  };
}

/** A user with a password or a Google account: someone who finished setup. */
const hasSignInMethod = sql<boolean>`exists (
  select 1 from ${accounts}
  where ${accounts.userId} = ${users.id}
    and (${accounts.providerId} = 'google' or (${accounts.providerId} = 'credential' and ${accounts.password} is not null))
)`;

/**
 * The newest unexpired setup (magic) link per address. Tokens are stored
 * hashed; the record's JSON value carries the email.
 */
async function outstandingSetupLinks() {
  const rows = await officerDatabase()
    .select({ value: verifications.value, expiresAt: verifications.expiresAt })
    .from(verifications)
    .where(and(like(verifications.identifier, 'magic-link:%'), gt(verifications.expiresAt, sql`now()`)));

  const newest = new Map<string, Date>();
  for (const { value, expiresAt } of rows) {
    let email: unknown;
    try {
      email = (JSON.parse(value) as { email?: unknown }).email;
    } catch {
      continue;
    }
    if (typeof email !== 'string') continue;
    const key = normalizeOfficerEmail(email);
    const at = new Date(expiresAt);
    if (!newest.has(key) || newest.get(key)! < at) newest.set(key, at);
  }
  return newest;
}

/** Everyone with workspace access, by email, with account details when they have signed in. */
export async function officerMembers(): Promise<OfficerMember[]> {
  const rows = await officerDatabase()
    .select({
      email: editors.email,
      role: editors.role,
      enrolled: sql<boolean>`coalesce(${hasSignInMethod}, false)`,
      name: users.name,
      image: users.image,
    })
    .from(editors)
    .leftJoin(users, eq(users.email, editors.email))
    .orderBy(editors.email);
  const links = rows.some((row) => !row.enrolled) ? await outstandingSetupLinks() : new Map<string, Date>();
  return rows.map((row) => toOfficerMember(row, links.get(normalizeOfficerEmail(row.email)) ?? null));
}

/**
 * Whether an admin may resend an invitation to this address now: it must
 * still be invited, have no sign-in method yet, and not have been emailed in
 * the last minute (the per-recipient cooldown would drop the message).
 */
export async function invitationResendStatus(email: string): Promise<'ok' | 'not_invited' | 'enrolled' | 'cooldown'> {
  const target = normalizeOfficerEmail(email);
  const [row] = await officerDatabase()
    .select({ enrolled: sql<boolean>`coalesce(${hasSignInMethod}, false)` })
    .from(editors)
    .leftJoin(users, eq(users.email, editors.email))
    .where(eq(editors.email, target));
  if (!row) return 'not_invited';
  if (row.enrolled) return 'enrolled';

  const secret = process.env.BETTER_AUTH_SECRET;
  if (secret) {
    const [cooling] = await officerDatabase()
      .select({ recipient: emailCooldowns.recipient })
      .from(emailCooldowns)
      .where(
        and(
          eq(emailCooldowns.recipient, emailCooldownKey(target, secret)),
          gt(emailCooldowns.availableAt, sql`statement_timestamp()`)
        )
      );
    if (cooling) return 'cooldown';
  }
  return 'ok';
}
