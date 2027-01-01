import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { afterEach, test } from 'node:test';
import { drizzle } from 'drizzle-orm/node-postgres';
import { contactFormSchema } from '../lib/contact';
import { officerAmbassadors } from '../lib/officers/ambassadors';
import { signDiscardToken, verifyDiscardToken } from '../lib/officers/discard-token';
import { officerListings } from '../lib/officers/listings';
import { discardListingImage } from '../lib/officers/storage';
import { POST as postContact } from '../src/app/api/contact/route';
import { detectAlreadyApplied } from './officer-migration-checks.mjs';

const imageUrl =
  'https://synthetic.supabase.co/storage/v1/object/public/listing-images/event/0f8fad5b-d9cb-469f-a165-70867728950e.png';
const originalFetch = globalThis.fetch;
const originalEnv = Object.fromEntries(
  [
    'RCC_DATABASE_URL',
    'RCC_SUPABASE_URL',
    'RCC_SUPABASE_SERVICE_ROLE_KEY',
    'RCC_SUPABASE_STORAGE_BUCKET',
    'RCC_AUTH_TRUSTED_IP_HEADER',
    'VERCEL',
    'GOOGLE_SCRIPT_URL',
    'GOOGLE_SCRIPT_SECRET',
  ].map((key) => [key, process.env[key]])
);
const state = globalThis as { rccOfficerDatabase?: unknown };

afterEach(() => {
  globalThis.fetch = originalFetch;
  delete state.rccOfficerDatabase;
  for (const [key, value] of Object.entries(originalEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

function mockDatabase(respond: (query: string, params: unknown[]) => unknown[]) {
  const queries: string[] = [];
  const client = {
    async query(config: { text: string }, params: unknown[] = []) {
      const query = config.text.replace(/\s+/g, ' ').trim();
      queries.push(query);
      return { rows: respond(query, params) };
    },
  };
  process.env.RCC_DATABASE_URL = 'postgresql://rcc_officer_runtime:synthetic@127.0.0.1:5432/postgres';
  state.rccOfficerDatabase = drizzle(client as never);
  return queries;
}

test('visitor roster query and payload omit student identity while editor payload preserves it', async () => {
  const row = {
    team: '7',
    teamName: 'Synthetic team',
    fullName: 'Synthetic name',
    role: 'Synthetic role',
    headshotUrl: null,
    linkedinUrl: null,
    student: '42',
    semester: '2026-fall',
    email: 'synthetic@example.test',
  };
  const queries = mockDatabase(() => [row]);

  assert.deepEqual(await officerAmbassadors('2026-fall', 'visitor'), [
    {
      team: 7,
      teamName: row.teamName,
      fullName: row.fullName,
      role: row.role,
      headshotUrl: null,
      linkedinUrl: null,
    },
  ]);
  assert.doesNotMatch(queries[0].split(' from ')[0], /a\.student|preferred_email|a\.semester/);
  assert.deepEqual(await officerAmbassadors('2026-fall', 'editor'), [{ ...row, team: 7, student: 42 }]);
  assert.match(queries[1], /preferred_email/);
});

test('visitor listing query selects published rows and display columns only', async () => {
  const params: unknown[][] = [];
  const queries = mockDatabase((_, values) => {
    params.push(values);
    return [];
  });
  await officerListings('opportunity', 'visitor');
  await officerListings('opportunity', 'admin');
  assert.deepEqual(params, [['opportunity', true], ['opportunity']]);
  assert.match(queries[0], /where .*"kind" = \$1 and .*"published" = \$2/);
  assert.doesNotMatch(queries[0], /"event_details"/);
  assert.match(queries[1], /"event_details"/);
});

test('discard tokens are bound to the uploader and specific URL and expire', () => {
  const secret = 'synthetic-auth-secret';
  const now = Date.UTC(2026, 6, 1);
  const token = signDiscardToken(secret, 'officer@sjsu.edu', imageUrl, now);
  assert.ok(verifyDiscardToken(secret, 'Officer@sjsu.edu', imageUrl, token, now));
  assert.ok(!verifyDiscardToken(secret, 'other@sjsu.edu', imageUrl, token, now));
  assert.ok(!verifyDiscardToken(secret, 'officer@sjsu.edu', imageUrl.replace('.png', '.jpg'), token, now));
  assert.ok(!verifyDiscardToken(secret, 'officer@sjsu.edu', imageUrl, token, now + 60 * 60 * 1000));
  assert.ok(!verifyDiscardToken(secret, 'officer@sjsu.edu', imageUrl, token + '0', now));
});

test('discard locks before checking both tables, keeps used images, and commits before touching storage', async () => {
  process.env.RCC_SUPABASE_URL = 'https://synthetic.supabase.co';
  process.env.RCC_SUPABASE_SERVICE_ROLE_KEY = 'synthetic-service-role';
  process.env.RCC_SUPABASE_STORAGE_BUCKET = 'listing-images';

  let used = true;
  const queries = mockDatabase((query) => (query.startsWith('select exists') ? [{ used }] : []));
  let storageRequests = 0;
  globalThis.fetch = (async () => {
    storageRequests += 1;
    assert.equal(queries.at(-1), 'commit');
    assert.match(queries.at(-2) ?? '', /set discarded = true/);
    return Response.json([]);
  }) as typeof fetch;

  assert.equal(await discardListingImage(imageUrl), 'kept');
  assert.equal(storageRequests, 0);
  assert.match(queries[1], /on conflict .* do update/);
  assert.match(queries[2], /public.rcc_listings .*union all.*public.ambassadors/);
  assert.equal(queries[3], 'commit');

  used = false;
  assert.equal(await discardListingImage(imageUrl), 'deleted');
  assert.equal(storageRequests, 1);
});

test('discard stays closed if the database guard is unavailable', async () => {
  process.env.RCC_SUPABASE_URL = 'https://synthetic.supabase.co';
  process.env.RCC_SUPABASE_SERVICE_ROLE_KEY = 'synthetic-service-role';
  process.env.RCC_SUPABASE_STORAGE_BUCKET = 'listing-images';
  mockDatabase((query) => {
    if (query.startsWith('insert into public.rcc_officer_image_guards')) throw new Error('synthetic missing guard');
    return [];
  });
  globalThis.fetch = (() => assert.fail('Storage must not be called')) as typeof fetch;
  assert.equal(await discardListingImage(imageUrl), 'unavailable');
});

test('public view migration restricts calendar semesters in Pacific time and retains read-only grants', () => {
  const sql = readFileSync(
    new URL('../supabase/migrations/13_public_ambassador_semester_window.sql', import.meta.url),
    'utf8'
  );
  assert.match(sql, /America\/Los_Angeles/);
  assert.match(sql, /extract\(month from pacific_date\) >= 8/);
  assert.match(sql, /between w\.current_semester - 3 and w\.current_semester/);
  assert.match(sql, /revoke all on public\.public_ambassadors_view from public, anon, authenticated;/);
  assert.match(sql, /grant select on public\.public_ambassadors_view to anon, authenticated;/);
});

test('base table detection requires row security and safe relation and column grants across the roster', async () => {
  const checked: string[] = [];
  const unsafe = new Set<string>(['public.teams']);
  const client = {
    async query(query: string, [table, roles]: [string, string[]]) {
      assert.match(query, /relrowsecurity/);
      assert.match(query, /has_table_privilege/);
      assert.match(query, /has_column_privilege/);
      assert.deepEqual(roles, ['anon', 'authenticated']);
      checked.push(table);
      return { rows: [{ applied: !unsafe.has(table) }] };
    },
  };
  assert.equal(await detectAlreadyApplied(client, '10a_ambassador_base_tables.sql'), false);
  assert.deepEqual(checked.splice(0), ['public.students', 'public.teams']);
  unsafe.clear();
  assert.equal(await detectAlreadyApplied(client, '10a_ambassador_base_tables.sql'), true);
  assert.deepEqual(checked, ['public.students', 'public.teams', 'public.ambassadors']);
});

const form = {
  fullName: 'Example Name',
  email: 'test@example.test',
  subject: 'Working groups',
  message: 'First line\nSecond line.',
};
function receiveContact(body: BodyInit, headers = {}) {
  process.env.GOOGLE_SCRIPT_URL = 'https://script.example.test/send';
  process.env.GOOGLE_SCRIPT_SECRET = 'synthetic-contact-secret';
  return postContact(
    new Request('https://rcc.example.test/api/contact', {
      method: 'POST',
      headers,
      body,
      duplex: 'half',
    } as RequestInit)
  );
}

test('contact rejects CR/LF in metadata before trimming, and enforces field lengths', () => {
  assert.ok(contactFormSchema.safeParse(form).success);
  for (const field of ['fullName', 'email', 'subject'] as const) {
    assert.ok(!contactFormSchema.safeParse({ ...form, [field]: form[field] + '\r\n' }).success);
  }
  for (const [field, length] of Object.entries({
    fullName: 101,
    email: 255,
    subject: 151,
    message: 5001,
    website: 201,
  })) {
    assert.ok(!contactFormSchema.safeParse({ ...form, [field]: 'a'.repeat(length) }).success);
  }
});

test('contact rejects an oversized declared or streamed request before database or upstream work', async () => {
  const queries = mockDatabase(() => assert.fail('The database must not be called'));
  globalThis.fetch = (() => assert.fail('The mail endpoint must not be called')) as typeof fetch;
  assert.equal((await receiveContact('{}', { 'content-length': '16385' })).status, 413);

  let chunks = 0;
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      chunks += 1;
      if (chunks > 24) controller.close();
      else controller.enqueue(new Uint8Array(1024));
    },
  });
  assert.equal((await receiveContact(stream)).status, 413);
  assert.ok(chunks < 24);
  assert.equal(queries.length, 0);
});

test('contact quota uses the trusted IP, returns 429 when exhausted, and passes a timeout upstream', async () => {
  process.env.RCC_AUTH_TRUSTED_IP_HEADER = 'x-edge-ip';
  const buckets: string[] = [];
  let accepted = true;
  mockDatabase((query, params) => {
    assert.match(query, /insert into public\.rcc_contact_rate_limit.* on conflict \(key\) do update/);
    assert.match(query, /where quota\.count/);
    assert.equal(params[3], 5);
    buckets.push(String(params[0]));
    return accepted ? [{ '?column?': 1 }] : [];
  });
  let calls = 0;
  globalThis.fetch = (async (url, options) => {
    calls += 1;
    assert.equal(url, 'https://script.example.test/send');
    assert.ok(options?.signal instanceof AbortSignal);
    return Response.json({ ok: true });
  }) as typeof fetch;

  assert.equal((await receiveContact(JSON.stringify(form), { 'x-edge-ip': '2001:db8::1' })).status, 200);
  accepted = false;
  const response = await receiveContact(JSON.stringify(form), {
    'x-edge-ip': '2001:0db8:0000:0000:0000:0000:0000:0001',
    'x-forwarded-for': '192.0.2.4',
  });
  assert.equal(response.status, 429);
  assert.equal(response.headers.get('retry-after'), '600');
  assert.deepEqual(buckets, [buckets[0], buckets[0]]);
  assert.match(buckets[0], /^rcc-contact:[a-f0-9]{64}$/);
  await receiveContact(JSON.stringify(form), { 'x-forwarded-for': '192.0.2.4' });
  assert.equal(buckets[2], 'rcc-contact:unknown');
  assert.equal(calls, 1);
});
