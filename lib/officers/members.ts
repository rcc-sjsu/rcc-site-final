import { eq } from 'drizzle-orm';
import { officerDatabase } from './db';
import type { OfficerRole } from './email';
import { editors, users } from './schema';
import { safeHttpsUrl } from './url';

export type OfficerMember = {
  email: string;
  role: OfficerRole;
  /** Display name from the member's account, or null before first sign-in. */
  name: string | null;
  /** HTTPS avatar URL from the member's account (e.g. Google), or null. */
  image: string | null;
  /** 'active' once an account exists for the email; 'invited' until then. */
  status: 'invited' | 'active';
};

export function toOfficerMember(row: {
  email: string;
  role: OfficerRole;
  userId: string | null;
  name: string | null;
  image: string | null;
}): OfficerMember {
  return {
    email: row.email,
    role: row.role,
    name: row.name?.trim() || null,
    image: safeHttpsUrl(row.image),
    status: row.userId ? 'active' : 'invited',
  };
}

/** Everyone with workspace access, by email, with account details when they have signed in. */
export async function officerMembers(): Promise<OfficerMember[]> {
  const rows = await officerDatabase()
    .select({ email: editors.email, role: editors.role, userId: users.id, name: users.name, image: users.image })
    .from(editors)
    .leftJoin(users, eq(users.email, editors.email))
    .orderBy(editors.email);
  return rows.map(toOfficerMember);
}
