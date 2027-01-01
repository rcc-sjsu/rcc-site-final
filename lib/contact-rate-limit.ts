import { createHash } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { trustedClientIp } from './officers/client-ip';
import { officerDatabase } from './officers/db';

export const CONTACT_WINDOW_SECONDS = 10 * 60;
const CONTACT_MAX_REQUESTS = 5;

export async function takeContactQuota(headers: Headers) {
  const ip = trustedClientIp(headers);
  const bucket = ip ? createHash('sha256').update(ip).digest('hex') : 'unknown';
  // With no trusted IP all unidentified
  // clients share one bucket, so spoofed forwarding headers can't evade it.
  const key = `rcc-contact:${bucket}`;
  const windowMs = CONTACT_WINDOW_SECONDS * 1000;
  // Own table (migration 16): Better Auth prunes rcc_auth_rate_limit on its
  // own window, which would reset these counters early.
  const { rows } = await officerDatabase().execute(sql`
    insert into public.rcc_contact_rate_limit as quota (key, count, window_started_at)
    values (${key}, 1, floor(extract(epoch from statement_timestamp()) * 1000)::bigint)
    on conflict (key) do update set
      count = case when excluded.window_started_at - quota.window_started_at >= ${windowMs} then 1 else quota.count + 1 end,
      window_started_at = case when excluded.window_started_at - quota.window_started_at >= ${windowMs}
        then excluded.window_started_at else quota.window_started_at end
    where quota.count < ${CONTACT_MAX_REQUESTS} or excluded.window_started_at - quota.window_started_at >= ${windowMs}
    returning 1
  `);
  return rows.length === 1;
}
