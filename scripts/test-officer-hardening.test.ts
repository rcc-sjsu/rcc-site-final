// Offline tests for the round-2 hardening: redirects, auth IP headers,
// session freshness, Supabase image hosts, and member listing data.
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { drizzle } from 'drizzle-orm/node-postgres';
import { resolveTrustedIpHeader } from '../lib/officers/client-ip';
import { isSessionFresh, REAUTH_REQUIRED_RESULT } from '../lib/officers/form-actions';
import { officerMembers, toOfficerMember } from '../lib/officers/members';
import { safeInternalRedirect, safeListingImageUrl } from '../lib/officers/url';
import {
  configuredSupabaseHosts,
  isAllowedSupabaseImageHost,
  supabaseImageRemotePatterns,
} from '../lib/supabase/image-hosts';

const savedEnv = { ...process.env };
afterEach(() => {
  for (const key of ['RCC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_URL', 'RCC_DATABASE_URL']) {
    if (savedEnv[key] === undefined) delete process.env[key];
    else process.env[key] = savedEnv[key];
  }
  delete (globalThis as { rccOfficerDatabase?: unknown }).rccOfficerDatabase;
});

test('internal redirects reject paths that normalize to another origin', () => {
  for (const unsafe of [
    '/.//evil.com',
    '/..//evil.com',
    '/%2e//evil.com',
    '/%2E%2E//evil.com',
    '/a/.././/evil.com',
    '/\t/x.com',
    '/\n/x.com',
    '/\r/x.com',
    '/\\x.com',
    '/\\\\x.com',
    '//evil.com',
    'https://evil.com',
  ]) {
    assert.equal(safeInternalRedirect(unsafe, '/fallback'), '/fallback', JSON.stringify(unsafe));
  }
  assert.equal(safeInternalRedirect('/a/../dashboard?view=account'), '/dashboard?view=account');
  assert.equal(safeInternalRedirect('/events#schedule'), '/events#schedule');
});

test('chooses a trusted client IP header for auth rate limits', () => {
  assert.deepEqual(resolveTrustedIpHeader({ RCC_AUTH_TRUSTED_IP_HEADER: ' CF-Connecting-IP ' }), {
    header: 'cf-connecting-ip',
  });
  assert.deepEqual(resolveTrustedIpHeader({ VERCEL: '1', NODE_ENV: 'production' }), { header: 'x-real-ip' });
  assert.deepEqual(resolveTrustedIpHeader({ VERCEL: '1', RCC_AUTH_TRUSTED_IP_HEADER: 'x-forwarded-for' }), {
    header: 'x-forwarded-for',
  });
  const production = resolveTrustedIpHeader({ NODE_ENV: 'production' });
  assert.equal(production.header, undefined);
  assert.match(production.warning ?? '', /RCC_AUTH_TRUSTED_IP_HEADER/);
  assert.deepEqual(resolveTrustedIpHeader({ NODE_ENV: 'development' }), { header: undefined });
  const invalid = resolveTrustedIpHeader({ RCC_AUTH_TRUSTED_IP_HEADER: 'x-real-ip\r\nx' });
  assert.equal(invalid.header, undefined);
  assert.ok(invalid.warning);
});

test('sensitive account changes need a session created in the last 10 minutes', () => {
  const now = new Date('2026-12-31T12:00:00Z');
  assert.equal(isSessionFresh(new Date('2026-12-31T11:55:00Z'), now), true);
  assert.equal(isSessionFresh('2026-12-31T11:50:01Z', now), true);
  assert.equal(isSessionFresh(new Date('2026-12-31T11:50:00Z'), now), false);
  assert.equal(isSessionFresh(new Date('2026-12-30T12:00:00Z'), now), false);
  assert.equal(isSessionFresh(undefined, now), false);
  assert.equal(isSessionFresh('not a date', now), false);
  assert.equal(isSessionFresh(new Date('2027-01-01T12:00:00Z'), now), false, 'far-future timestamps are not fresh');
  assert.equal(isSessionFresh(new Date('2026-12-31T11:59:00Z'), now, 30), false, 'custom max age');
  assert.equal(REAUTH_REQUIRED_RESULT.reauth, true);
  assert.equal(REAUTH_REQUIRED_RESULT.success, undefined);
});

test('pins next/image Supabase hosts to the configured projects', () => {
  assert.deepEqual(
    supabaseImageRemotePatterns({
      RCC_SUPABASE_URL: 'https://covers.supabase.co',
      NEXT_PUBLIC_SUPABASE_URL: 'https://heads.supabase.co/',
    }),
    [
      { protocol: 'https', hostname: 'covers.supabase.co', pathname: '/storage/v1/object/public/**' },
      { protocol: 'https', hostname: 'heads.supabase.co', pathname: '/storage/v1/object/public/**' },
    ]
  );
  assert.deepEqual(
    configuredSupabaseHosts({
      RCC_SUPABASE_URL: 'https://SAME.supabase.co',
      NEXT_PUBLIC_SUPABASE_URL: 'https://same.supabase.co',
    }),
    ['same.supabase.co']
  );
  assert.deepEqual(supabaseImageRemotePatterns({}), [
    { protocol: 'https', hostname: '*.supabase.co', pathname: '/storage/v1/object/public/**' },
  ]);
  assert.deepEqual(
    configuredSupabaseHosts({ RCC_SUPABASE_URL: 'http://x.supabase.co', NEXT_PUBLIC_SUPABASE_URL: 'nope' }),
    []
  );

  const env = { RCC_SUPABASE_URL: 'https://covers.supabase.co' };
  assert.equal(isAllowedSupabaseImageHost('covers.supabase.co', env), true);
  assert.equal(isAllowedSupabaseImageHost('attacker.supabase.co', env), false);
  assert.equal(isAllowedSupabaseImageHost('attacker.supabase.co', {}), true, 'documented wildcard fallback');
});

test('listing covers must come from the configured Supabase project when one is set', () => {
  process.env.RCC_SUPABASE_URL = 'https://covers.supabase.co';
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  const path = '/storage/v1/object/public/listing-images/event/a.png';
  assert.equal(safeListingImageUrl(`https://covers.supabase.co${path}`), `https://covers.supabase.co${path}`);
  assert.equal(safeListingImageUrl(`https://attacker.supabase.co${path}`), null);
});

test('member rows include account name, avatar, invited/active status and invite link expiry', async () => {
  assert.deepEqual(
    toOfficerMember({
      email: 'a@sjsu.edu',
      role: 'editor',
      enrolled: true,
      name: '  Ada ',
      image: 'https://lh3.example/a',
    }),
    {
      email: 'a@sjsu.edu',
      role: 'editor',
      name: 'Ada',
      image: 'https://lh3.example/a',
      status: 'active',
      linkExpiresAt: null,
    }
  );
  assert.deepEqual(
    toOfficerMember(
      { email: 'b@sjsu.edu', role: 'editor', enrolled: false, name: null, image: 'javascript:alert(1)' },
      new Date('2027-01-08T12:00:00Z')
    ),
    {
      email: 'b@sjsu.edu',
      role: 'editor',
      name: null,
      image: null,
      status: 'invited',
      linkExpiresAt: '2027-01-08T12:00:00.000Z',
    }
  );

  const queries: string[] = [];
  class FakeClient {
    async query(config: { text: string }) {
      queries.push(config.text);
      if (/rcc_auth_verification/.test(config.text)) {
        return {
          rows: [
            ['{"type":"magic-link","email":"C@sjsu.edu"}', '2027-01-08T12:00:00Z'],
            ['{"type":"magic-link","email":"c@sjsu.edu"}', '2027-01-02T12:00:00Z'],
            ['not json', '2027-01-09T12:00:00Z'],
          ],
        };
      }
      return {
        rows: [
          ['a@sjsu.edu', 'admin', true, 'Ada', null],
          // a setup link was redeemed (user row exists) but no sign-in method was added
          ['b@sjsu.edu', 'editor', false, '', null],
          ['c@sjsu.edu', 'editor', false, null, null],
        ],
      };
    }
  }
  process.env.RCC_DATABASE_URL = 'postgresql://rcc_officer_runtime:synthetic@127.0.0.1:5432/postgres';
  (globalThis as { rccOfficerDatabase?: unknown }).rccOfficerDatabase = drizzle(new FakeClient() as never);
  const members = await officerMembers();
  assert.deepEqual(
    members.map(({ email, status, linkExpiresAt }) => [email, status, linkExpiresAt]),
    [
      ['a@sjsu.edu', 'active', null],
      ['b@sjsu.edu', 'invited', null],
      ['c@sjsu.edu', 'invited', '2027-01-08T12:00:00.000Z'],
    ]
  );
  assert.match(queries[0], /left join "rcc_auth_user"/);
  assert.match(queries[0], /"rcc_auth_account"/);
  for (const query of queries) assert.equal(/\b(insert|update|delete)\b/i.test(query), false);
});
