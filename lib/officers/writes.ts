import { and, eq, inArray, isNotNull, ne, or, sql } from 'drizzle-orm';
import { officerDatabase } from './db';
import {
  canChangeMemberRole,
  canEditListings,
  isProtectedAdminEmail,
  normalizeOfficerEmail,
  type OfficerRole,
} from './email';
import { OfficerWriteError } from './form-actions';
import { canDisconnectSignInMethod, type SignInMethod } from './methods';
import { emailCooldownKey } from './auth-mail';
import { accounts, editors, emailCooldowns, listings, users } from './schema';

type Transaction = Parameters<Parameters<ReturnType<typeof officerDatabase>['transaction']>[0]>[0];
type ListingValues = typeof listings.$inferInsert;
type WriteOptions = {
  /**
   * Called after commit with a cover image URL that no listing references any
   * more, so the caller can remove the stored object.
   */
  onImageReleased?: (url: string) => void;
  /** Called after commit with the saved listing's id. */
  onSaved?: (id: number) => void;
};

export const COVER_IMAGE_MIGRATION_MESSAGE =
  'Cover images need a database update (migration 09). Remove the image to save now, or ask a site admin to apply the latest officer migrations.';
export const DELETE_MIGRATION_MESSAGE =
  'Deleting needs a database update (migration 08). Move the listing to draft instead, or ask a site admin to apply the latest officer migrations.';
export const ROLE_CHANGED_MESSAGE =
  'This member’s role changed since you opened the page. Refresh to see their current role.';
export const ROLE_MIGRATION_MESSAGE =
  'The Admin role needs a database update (migration 07). Invite as Editor for now, or ask a site admin to apply the latest officer migrations.';

/**
 * Column privileges the runtime role holds. Migrations 07–09 add grants the
 * app relies on; checking them first lets writes degrade with a clear message
 * (or skip an optional column) instead of failing with a permission error.
 */
async function runtimePrivileges<const T extends Record<string, string>>(tx: Transaction, checks: T) {
  const columns = Object.entries(checks).map(([name, check]) => sql`${sql.raw(check)} as ${sql.identifier(name)}`);
  const result = await tx.execute(sql`select ${sql.join(columns, sql`, `)}`);
  const row = (result.rows[0] ?? {}) as Record<string, unknown>;
  return Object.fromEntries(Object.keys(checks).map((name) => [name, row[name] === true])) as Record<keyof T, boolean>;
}

/**
 * The listing columns to write. Without migration 09 the runtime role cannot
 * write image_url, so the column is left out when there is no image to save.
 */
export function listingWriteColumns(values: ListingValues, imageColumnWritable: boolean) {
  const imageUrl = values.image_url ?? '';
  if (!imageColumnWritable && imageUrl) throw new OfficerWriteError(COVER_IMAGE_MIGRATION_MESSAGE);

  return {
    kind: values.kind,
    title: values.title,
    description: values.description ?? '',
    start_date: values.start_date ?? null,
    end_date: values.end_date ?? null,
    time_label: values.time_label ?? '',
    location: values.location ?? '',
    link: values.link ?? '',
    ...(imageColumnWritable ? { image_url: imageUrl } : {}),
    published: values.published ?? false,
  };
}

async function editorCanWriteListings(tx: Transaction, officer: string) {
  const [access] = await tx
    .select({ role: editors.role })
    .from(editors)
    .where(eq(editors.email, normalizeOfficerEmail(officer)))
    .for('share');
  return Boolean(access && canEditListings(access.role));
}

async function isImageUnreferenced(tx: Transaction, url: string) {
  const [other] = await tx.select({ id: listings.id }).from(listings).where(eq(listings.image_url, url)).limit(1);
  return !other;
}

export async function writeListing(
  officer: string,
  id: number | null,
  values: ListingValues,
  options: WriteOptions = {}
) {
  let savedId: number | null = null;
  const outcome = await officerDatabase().transaction(async (tx) => {
    if (!(await editorCanWriteListings(tx, officer))) return { saved: false, released: null };

    const privileges = await runtimePrivileges(tx, {
      image_column:
        id === null
          ? `has_column_privilege('public.rcc_listings', 'image_url', 'INSERT')`
          : `has_column_privilege('public.rcc_listings', 'image_url', 'UPDATE')`,
    });
    const writable = listingWriteColumns(values, privileges.image_column);

    if (id !== null) {
      // Lock the row so a concurrent save cannot release an image this save
      // still references.
      const [previous] = await tx
        .select({ image_url: listings.image_url })
        .from(listings)
        .where(and(eq(listings.id, id), eq(listings.kind, writable.kind)))
        .for('update');
      if (!previous) return { saved: false, released: null };

      const [saved] = await tx
        .update(listings)
        .set(writable)
        .where(and(eq(listings.id, id), eq(listings.kind, writable.kind)))
        .returning({ id: listings.id });
      if (!saved) return { saved: false, released: null };
      savedId = saved.id;

      const replaced =
        'image_url' in writable && previous.image_url && previous.image_url !== writable.image_url
          ? previous.image_url
          : null;
      return { saved: true, released: replaced && (await isImageUnreferenced(tx, replaced)) ? replaced : null };
    }

    // The runtime role has column-level INSERT grants. Name every column
    // explicitly; Drizzle's insert builder lists defaulted columns too.
    const inserted =
      'image_url' in writable
        ? await tx.execute(sql`
            insert into public.rcc_listings
              (kind, title, description, start_date, end_date, time_label, location, link, image_url, published)
            values
              (${writable.kind}, ${writable.title}, ${writable.description}, ${writable.start_date}, ${writable.end_date}, ${writable.time_label}, ${writable.location}, ${writable.link}, ${writable.image_url}, ${writable.published})
            returning id
          `)
        : await tx.execute(sql`
            insert into public.rcc_listings
              (kind, title, description, start_date, end_date, time_label, location, link, published)
            values
              (${writable.kind}, ${writable.title}, ${writable.description}, ${writable.start_date}, ${writable.end_date}, ${writable.time_label}, ${writable.location}, ${writable.link}, ${writable.published})
            returning id
          `);
    const insertedId = Number((inserted.rows[0] as { id?: unknown } | undefined)?.id);
    if (Number.isInteger(insertedId)) savedId = insertedId;
    return { saved: inserted.rows.length > 0, released: null };
  });

  if (outcome.saved && outcome.released) options.onImageReleased?.(outcome.released);
  if (outcome.saved && savedId !== null) options.onSaved?.(savedId);
  return outcome.saved;
}

export async function removeListing(
  officer: string,
  id: number,
  kind: 'event' | 'opportunity',
  options: WriteOptions = {}
) {
  const outcome = await officerDatabase().transaction(async (tx) => {
    if (!(await editorCanWriteListings(tx, officer))) return { deleted: false, released: null };

    const privileges = await runtimePrivileges(tx, {
      delete: `has_table_privilege('public.rcc_listings', 'DELETE')`,
    });
    if (!privileges.delete) throw new OfficerWriteError(DELETE_MIGRATION_MESSAGE);

    const [deleted] = await tx
      .delete(listings)
      .where(and(eq(listings.id, id), eq(listings.kind, kind)))
      .returning({ id: listings.id, image_url: listings.image_url });
    if (!deleted) return { deleted: false, released: null };

    const image = deleted.image_url;
    return { deleted: true, released: image && (await isImageUnreferenced(tx, image)) ? image : null };
  });

  if (outcome.deleted && outcome.released) options.onImageReleased?.(outcome.released);
  return outcome.deleted;
}

/**
 * Deletes every way an address without access could sign in: outstanding
 * setup and reset tokens, and its auth user row, which takes the sessions and
 * sign-in methods with it (on delete cascade). A later invitation therefore
 * gets a brand-new user id, and any request still in flight for the old one
 * fails on the foreign key. The database only lets the runtime role delete
 * users whose address has no invitation (migration 17).
 */
async function purgeSignInState(tx: Transaction, target: string) {
  // Lock in the same order a password write does (the credential row, then
  // its trigger's setup-link delete), so the two can't deadlock.
  const targetUsers = await tx.select({ id: users.id }).from(users).where(eq(users.email, target)).for('update');
  if (targetUsers.length) {
    await tx
      .select({ id: accounts.id })
      .from(accounts)
      .where(
        inArray(
          accounts.userId,
          targetUsers.map((user) => user.id)
        )
      )
      .for('update');
  }
  // Reset tokens store the user id; setup (magic link) tokens store a JSON
  // payload with the email.
  await tx.execute(sql`
    delete from public.rcc_auth_verification
    where value in (select id from public.rcc_auth_user where email = ${target})
       or (identifier like 'magic-link:%'
           and strpos(lower(value), ${JSON.stringify({ email: target }).slice(1, -1)}) > 0)
  `);
  await tx.delete(users).where(eq(users.email, target));
  // A new invitation should email a fresh link, not be held back by the
  // previous link's per-recipient cooldown.
  const secret = process.env.BETTER_AUTH_SECRET;
  if (secret) {
    await tx
      .update(emailCooldowns)
      .set({ availableAt: sql`statement_timestamp()` })
      .where(eq(emailCooldowns.recipient, emailCooldownKey(target, secret)));
  }
}

export async function changeEditorAccess(
  admin: string,
  email: string,
  operation: 'invite' | 'revoke' | 'set-role',
  role: OfficerRole = 'editor',
  expectedRole?: OfficerRole
) {
  const actor = normalizeOfficerEmail(admin);
  const target = normalizeOfficerEmail(email);

  return officerDatabase().transaction(async (tx) => {
    const [access] = await tx
      .select({ email: editors.email })
      .from(editors)
      .where(and(eq(editors.email, actor), eq(editors.role, 'admin')))
      .for('share');
    if (!access) return false;

    // Admins cannot lock themselves out; another admin has to do it.
    if (target === actor && (operation === 'revoke' || role !== 'admin')) return false;

    if (operation === 'invite') {
      if (!canChangeMemberRole(target, role).allowed) return false;
      const privileges = await runtimePrivileges(tx, {
        role_column: `has_column_privilege('public.rcc_editors', 'role', 'INSERT')`,
      });
      // Before migration 07 the runtime role may insert only the email, and
      // the column default (and RLS policy) make that an Editor.
      if (!privileges.role_column && role !== 'editor') throw new OfficerWriteError(ROLE_MIGRATION_MESSAGE);

      const [existing] = await tx
        .select({ email: editors.email })
        .from(editors)
        .where(eq(editors.email, target))
        .for('update');
      if (existing) throw new OfficerWriteError('This email already has access.');
      // Start the invitation from a clean slate: any account left from an
      // earlier invitation (or created by a request that was in flight when
      // access was removed) is deleted, so nothing from before carries over.
      await purgeSignInState(tx, target);

      const inserted = privileges.role_column
        ? await tx.execute(sql`
            insert into public.rcc_editors (email, role) values (${target}, ${role})
            on conflict (email) do nothing
            returning email
          `)
        : await tx.execute(sql`
            insert into public.rcc_editors (email) values (${target})
            on conflict (email) do nothing
            returning email
          `);
      if (inserted.rows.length === 0) throw new OfficerWriteError('This email already has access.');
      return true;
    }

    if (operation === 'set-role') {
      if (!canChangeMemberRole(target, role).allowed || isProtectedAdminEmail(target)) return false;
      const privileges = await runtimePrivileges(tx, {
        role_column: `has_column_privilege('public.rcc_editors', 'role', 'UPDATE')`,
      });
      if (!privileges.role_column) throw new OfficerWriteError(ROLE_MIGRATION_MESSAGE);

      if (!expectedRole) return false;
      // Compare-and-set: only change the role the admin actually saw, so a stale
      // picker or Undo can't overwrite a newer change (e.g. a fresh Admin promotion).
      const [updated] = await tx
        .update(editors)
        .set({ role })
        .where(and(eq(editors.email, target), eq(editors.role, expectedRole)))
        .returning({ email: editors.email });
      if (!updated) throw new OfficerWriteError(ROLE_CHANGED_MESSAGE);
      return true;
    }

    if (isProtectedAdminEmail(target)) return false;
    const [revoked] = await tx
      .delete(editors)
      .where(
        and(
          eq(editors.email, target),
          ne(editors.email, actor),
          // Compare-and-set like role changes: a removal confirmed from a stale
          // view must not revoke someone another admin just promoted.
          expectedRole ? eq(editors.role, expectedRole) : undefined
        )
      )
      .returning({ email: editors.email });
    if (!revoked) {
      if (!expectedRole) return false;
      const [current] = await tx.select({ role: editors.role }).from(editors).where(eq(editors.email, target));
      if (current) throw new OfficerWriteError(ROLE_CHANGED_MESSAGE);
      return false;
    }

    // Removing access also removes every way back in. If the address is
    // invited again (possibly for a new holder of a shared or reassigned
    // mailbox), the old password and Google link must not work: the invitee
    // re-enrolls through a fresh setup email.
    await purgeSignInState(tx, target);
    return true;
  });
}

export async function disconnectSignInMethod(
  userId: string,
  method: SignInMethod
): Promise<{ ok: true } | { ok: false; reason: 'not_found' | 'last_method' }> {
  return officerDatabase().transaction(async (tx) => {
    const linked = await tx
      .select({ id: accounts.id, providerId: accounts.providerId })
      .from(accounts)
      .where(
        and(
          eq(accounts.userId, userId),
          or(
            eq(accounts.providerId, 'google'),
            and(eq(accounts.providerId, 'credential'), isNotNull(accounts.password))
          )
        )
      )
      .for('update');

    const methods = {
      google: linked.some(({ providerId }) => providerId === 'google'),
      password: linked.some(({ providerId }) => providerId === 'credential'),
    };
    const check = canDisconnectSignInMethod(methods, method);
    if (!check.allowed) return { ok: false, reason: check.reason };

    const providerId = method === 'google' ? 'google' : 'credential';
    await tx.delete(accounts).where(and(eq(accounts.userId, userId), eq(accounts.providerId, providerId)));
    return { ok: true };
  });
}
