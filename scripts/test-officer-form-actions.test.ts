import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validateOfficerDatabaseUrl, officerPoolConfig } from '../lib/officers/db';
import { canChangeMemberRole, canEditListings, isProtectedAdminEmail } from '../lib/officers/email';
import {
  listingValuesFromForm,
  persistOfficerForm,
  validateListingForm,
  validateMemberChange,
} from '../lib/officers/form-actions';
import { detectImageType } from '../lib/officers/storage';
import { canDisconnectSignInMethod } from '../lib/officers/methods';
import {
  safeExternalUrl,
  safeHttpsUrl,
  safeImageUrl,
  safeInternalRedirect,
  safeListingImageUrl,
} from '../lib/officers/url';
import { loadEvents, splitListingDescription } from '../src/app/(public)/events/data/loadEvents';

function listingForm(overrides: Record<string, string> = {}) {
  const values = {
    id: '',
    kind: 'event',
    title: 'Synthetic event',
    description: '',
    startDate: '2027-02-26',
    endDate: '',
    time: '',
    location: '',
    link: '',
    published: 'on',
    ...overrides,
  };
  const form = new FormData();
  for (const [name, value] of Object.entries(values)) form.set(name, value);
  return form;
}

test('requires an explicit publication intent and accepts drafts and published listings', () => {
  const published = validateListingForm(listingForm());
  assert.equal(published.data?.published, true);

  const draft = validateListingForm(listingForm({ published: 'off' }));
  assert.equal(draft.data?.published, false);

  const omitted = listingForm();
  omitted.delete('published');
  assert.deepEqual(validateListingForm(omitted).error, { message: 'Refresh the dashboard and try again.' });
});

test('validates database-compatible dates and text with field-specific feedback', () => {
  for (const [name, value, expected] of [
    ['startDate', '0000-01-01', 'Enter a valid start date.'],
    ['startDate', '2027-02-29', 'Enter a valid start date.'],
    ['startDate', '', 'Enter a start date.'],
    ['endDate', '2027-02-25', 'End date must be on or after the start date.'],
    ['endDate', '2027-02-30', 'Enter a valid end date.'],
    ['title', 'text\0that cannot be stored', 'Remove invalid characters and try again.'],
    ['title', '   ', 'Enter a title (up to 160 characters).'],
    ['title', 'a'.repeat(161), 'Enter a title (up to 160 characters).'],
    ['time', 'a'.repeat(101), 'Use 100 characters or fewer.'],
    ['location', 'a'.repeat(251), 'Use 250 characters or fewer.'],
    ['link', 'javascript:alert(0)', 'Enter an HTTP or HTTPS link of 2,000 characters or fewer.'],
    ['link', 'https://' + 'a'.repeat(1993), 'Enter an HTTP or HTTPS link of 2,000 characters or fewer.'],
  ] as const) {
    const result = validateListingForm(listingForm({ [name]: value }));
    assert.equal(result.error?.fieldErrors?.[name], expected, `${name}=${value}`);
  }
  assert.equal(validateListingForm(listingForm({ startDate: '2028-02-29' })).data?.startDate, '2028-02-29');
  assert.equal(validateListingForm(listingForm({ title: 'a'.repeat(160) })).data?.title.length, 160);
});

test('rejects tampered metadata fields with a generic refresh message', () => {
  const invalidCases: Record<string, string>[] = [
    { id: '0' },
    { id: '-1' },
    { id: '01' },
    { id: '2147483648' },
    { kind: 'announcement' },
    { published: 'true' },
  ];
  for (const overrides of invalidCases) {
    assert.deepEqual(validateListingForm(listingForm(overrides)).error, {
      message: 'Refresh the dashboard and try again.',
    });
  }
  const omittedId = listingForm();
  omittedId.delete('id');
  assert.deepEqual(validateListingForm(omittedId).error, { message: 'Refresh the dashboard and try again.' });
  assert.equal(validateListingForm(listingForm({ id: '2147483647' })).data?.id, '2147483647');
});

test('normalizes CRLF line endings and defaults omitted optional text fields', () => {
  const descriptionWithCrlf = `${'a'.repeat(3989)}\r\n\r\n${'b'.repeat(9)}`;
  const normalized = validateListingForm(listingForm({ description: descriptionWithCrlf }));
  assert.equal(normalized.error, undefined);
  assert.equal(normalized.data?.description.length, 4000);
  assert.equal(normalized.data?.description.includes('\r'), false);

  const crOnly = validateListingForm(listingForm({ description: 'Line one\rLine two' }));
  assert.equal(crOnly.data?.description, 'Line one\nLine two');

  const omittedOptional = listingForm();
  omittedOptional.delete('description');
  omittedOptional.delete('link');
  const parsed = validateListingForm(omittedOptional);
  assert.equal(parsed.data?.description, '');
  assert.equal(parsed.data?.link, '');
});

test('allows opportunities without a start date and trims a valid request', () => {
  const result = validateListingForm(
    listingForm({
      kind: 'opportunity',
      startDate: '',
      title: '  Synthetic opportunity  ',
      link: '  https://example.com/  ',
    })
  );
  assert.equal(result.data?.title, 'Synthetic opportunity');
  assert.equal(result.data?.link, 'https://example.com/');
});

test('converts driver write failures into retryable feedback without exposing SQL parameters', async () => {
  const logs: unknown[][] = [];
  const original = console.error;
  console.error = (...args) => {
    logs.push(args);
  };
  try {
    for (const context of ['listing', 'editor access'] as const) {
      const result = await persistOfficerForm(async () => {
        throw new Error('DRIVER SQL parameter: synthetic-test@sjsu.edu');
      }, context);
      assert.deepEqual(result, { message: 'Unable to save right now. Try again in a moment.' });
    }
  } finally {
    console.error = original;
  }
  assert.deepEqual(logs, [['Officer listing write failed.'], ['Officer editor access write failed.']]);
  assert.equal(await persistOfficerForm(async () => true, 'listing'), undefined);
  assert.deepEqual(await persistOfficerForm(async () => false, 'listing'), {
    message: 'Unable to save this listing. Refresh the dashboard and try again.',
  });
  assert.deepEqual(await persistOfficerForm(async () => false, 'editor access'), {
    message: 'Unable to change access for this email.',
  });
});

test('splits CRLF and padded event descriptions cleanly and falls back when DB URL is unset', async () => {
  assert.deepEqual(splitListingDescription('  First paragraph\r\n\r\n  Second paragraph  \r\n\r\n'), [
    'First paragraph',
    'Second paragraph',
  ]);
  assert.deepEqual(splitListingDescription('Single\nline'), ['Single\nline']);
  assert.equal(splitListingDescription('   \r\n\r\n  '), undefined);

  const previous = process.env.RCC_DATABASE_URL;
  delete process.env.RCC_DATABASE_URL;
  try {
    const fallback = await loadEvents();
    assert.ok(fallback.length > 0);
  } finally {
    if (previous !== undefined) process.env.RCC_DATABASE_URL = previous;
  }
});

test('validates safe redirects, external links, and avatar/image URLs', () => {
  assert.equal(safeInternalRedirect('/dashboard'), '/dashboard');
  assert.equal(safeInternalRedirect('/events?tab=past#schedule'), '/events?tab=past#schedule');
  for (const unsafe of ['https://evil.example', '//evil.example', '/\\evil.example', 'javascript:alert(1)', '']) {
    assert.equal(safeInternalRedirect(unsafe, '/'), '/');
  }

  assert.equal(safeExternalUrl('https://example.com/path'), 'https://example.com/path');
  assert.equal(safeExternalUrl('http://example.com'), 'http://example.com/');
  assert.equal(safeExternalUrl('javascript:alert(1)'), null);
  assert.equal(safeExternalUrl('data:text/html,<script>alert(1)</script>'), null);

  assert.equal(safeImageUrl('/images/cover.png'), '/images/cover.png');
  assert.equal(safeImageUrl('//evil.example/img.png'), null);
  assert.equal(safeImageUrl('javascript:alert(1)'), null);
  assert.equal(safeImageUrl('https://example.com/img.png'), 'https://example.com/img.png');

  assert.equal(
    safeHttpsUrl('https://lh3.googleusercontent.com/a/avatar'),
    'https://lh3.googleusercontent.com/a/avatar'
  );
  assert.equal(safeHttpsUrl('http://example.com/avatar.png'), null);
  assert.equal(safeHttpsUrl('javascript:alert(1)'), null);
});

test('enforces runtime role, no options override, and verify-full TLS on remote DB URLs', () => {
  assert.doesNotThrow(() => validateOfficerDatabaseUrl('postgresql://rcc_officer_runtime:pw@127.0.0.1:5432/postgres'));
  assert.doesNotThrow(() =>
    validateOfficerDatabaseUrl(
      'postgresql://rcc_officer_runtime.projref:pw@aws-0-us-west-1.pooler.supabase.com:5432/postgres?sslmode=verify-full'
    )
  );
  for (const bad of [
    'postgresql://postgres:pw@db.example.com:5432/postgres?sslmode=verify-full',
    'postgresql://rcc_officer_runtime:pw@db.example.com:5432/postgres?user=postgres&sslmode=verify-full',
    'postgresql://rcc_officer_runtime:pw@db.example.com:5432/postgres?options=-csearch_path=public&sslmode=verify-full',
    'postgresql://rcc_officer_runtime:pw@db.example.com:5432/postgres',
    'postgresql://rcc_officer_runtime:pw@db.example.com:5432/postgres?sslmode=disable',
    'postgresql://rcc_officer_runtime:pw@db.example.com:5432/postgres?sslmode=no-verify',
    'postgresql://rcc_officer_runtime:pw@db.example.com:5432/postgres?sslmode=verify-full&uselibpqcompat=true',
  ]) {
    assert.throws(() => validateOfficerDatabaseUrl(bad), bad);
  }
});

test('prevents disconnecting the last remaining sign-in method', () => {
  assert.deepEqual(canDisconnectSignInMethod({ google: true, password: true }, 'google'), { allowed: true });
  assert.deepEqual(canDisconnectSignInMethod({ google: true, password: true }, 'password'), { allowed: true });
  assert.deepEqual(canDisconnectSignInMethod({ google: true, password: false }, 'google'), {
    allowed: false,
    reason: 'last_method',
  });
  assert.deepEqual(canDisconnectSignInMethod({ google: false, password: true }, 'password'), {
    allowed: false,
    reason: 'last_method',
  });
  assert.deepEqual(canDisconnectSignInMethod({ google: true, password: false }, 'password'), {
    allowed: false,
    reason: 'not_found',
  });
  assert.deepEqual(canDisconnectSignInMethod({ google: false, password: true }, 'google'), {
    allowed: false,
    reason: 'not_found',
  });
});

test('enforces role permissions and protects core admin accounts', () => {
  assert.equal(canEditListings('admin'), true);
  assert.equal(canEditListings('editor'), true);

  assert.equal(isProtectedAdminEmail('om.shah@sjsu.edu'), true);
  assert.equal(isProtectedAdminEmail('  OM.SHAH@SJSU.EDU '), true);
  assert.equal(isProtectedAdminEmail('rcc.sjsu@gmail.com'), true);
  assert.equal(isProtectedAdminEmail('other@sjsu.edu'), false);

  assert.deepEqual(canChangeMemberRole('om.shah@sjsu.edu', 'admin'), { allowed: true });
  assert.deepEqual(canChangeMemberRole('om.shah@sjsu.edu', 'editor'), {
    allowed: false,
    reason: 'protected_admin',
  });
  assert.deepEqual(canChangeMemberRole('rcc.sjsu@gmail.com', 'editor'), {
    allowed: false,
    reason: 'protected_admin',
  });
  assert.deepEqual(canChangeMemberRole('other@sjsu.edu', 'editor'), { allowed: true });
});

test('validates listing image URLs and detects image types from magic bytes', () => {
  assert.equal(
    validateListingForm(
      listingForm({ imageUrl: 'https://example.supabase.co/storage/v1/object/public/listing-images/event/abc.png' })
    ).data?.imageUrl,
    'https://example.supabase.co/storage/v1/object/public/listing-images/event/abc.png'
  );
  assert.ok(validateListingForm(listingForm({ imageUrl: 'javascript:alert(1)' })).error?.fieldErrors?.imageUrl);
  assert.ok(validateListingForm(listingForm({ imageUrl: '//evil.example/a.png' })).error?.fieldErrors?.imageUrl);

  assert.deepEqual(detectImageType(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])), {
    mime: 'image/png',
    extension: 'png',
  });
  assert.deepEqual(detectImageType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0])), {
    mime: 'image/jpeg',
    extension: 'jpg',
  });
  assert.equal(detectImageType(new TextEncoder().encode('<svg onload=alert(1)>')), null);
});

test('only accepts cover images next/image can serve on public pages', () => {
  const stored = 'https://abc123.supabase.co/storage/v1/object/public/listing-images/event/cover.png';
  assert.equal(safeListingImageUrl(stored), stored);
  assert.equal(safeListingImageUrl('/images/cover.png'), '/images/cover.png');
  for (const unsafe of [
    'https://tracker.example/pixel.png',
    'http://abc123.supabase.co/storage/v1/object/public/listing-images/event/cover.png',
    'https://abc123.supabase.co/rest/v1/students',
    'https://abc123.supabase.co:8443/storage/v1/object/public/a.png',
    'https://user:pw@abc123.supabase.co/storage/v1/object/public/a.png',
    'https://supabase.co.evil.example/storage/v1/object/public/a.png',
    '//abc123.supabase.co/storage/v1/object/public/a.png',
    '/images/../secret.png',
    '/images/cover.png?w=1',
    'javascript:alert(1)',
    '',
  ]) {
    assert.equal(safeListingImageUrl(unsafe), null, unsafe);
  }
  assert.equal(
    validateListingForm(listingForm({ imageUrl: 'https://tracker.example/pixel.png' })).error?.fieldErrors?.imageUrl,
    'Upload the cover image again.'
  );
});

test('maps listing forms to columns, clearing event-only fields for opportunities', () => {
  const event = validateListingForm(
    listingForm({ time: '5:00 PM', location: 'MLK 225', endDate: '2027-02-27', id: '12' })
  ).data;
  assert.ok(event);
  assert.deepEqual(listingValuesFromForm(event), {
    kind: 'event',
    title: 'Synthetic event',
    description: '',
    start_date: '2027-02-26',
    end_date: '2027-02-27',
    time_label: '5:00 PM',
    location: 'MLK 225',
    link: '',
    image_url: '',
    published: true,
  });

  const opportunity = validateListingForm(
    listingForm({ kind: 'opportunity', startDate: '2027-01-01', time: 'x', location: 'y', endDate: '' })
  ).data;
  assert.ok(opportunity);
  const values = listingValuesFromForm(opportunity);
  assert.equal(values.start_date, null);
  assert.equal(values.end_date, null);
  assert.equal(values.time_label, '');
  assert.equal(values.location, '');
});

function memberForm(values: Record<string, string>) {
  const form = new FormData();
  for (const [name, value] of Object.entries(values)) form.set(name, value);
  return form;
}

test('validates member access changes server-side', () => {
  const admin = 'admin@sjsu.edu';
  assert.deepEqual(validateMemberChange(memberForm({ operation: 'invite', email: ' New@SJSU.edu ' }), admin), {
    data: { email: 'new@sjsu.edu', operation: 'invite', role: 'editor' },
  });
  assert.deepEqual(
    validateMemberChange(
      memberForm({ operation: 'set-role', email: 'member@sjsu.edu', role: 'admin', expectedRole: 'editor' }),
      admin
    ),
    { data: { email: 'member@sjsu.edu', operation: 'set-role', role: 'admin', expectedRole: 'editor' } }
  );
  // A role change must say which role the admin saw (compare-and-set on the server).
  assert.equal(
    'error' in
      validateMemberChange(memberForm({ operation: 'set-role', email: 'member@sjsu.edu', role: 'admin' }), admin),
    true
  );

  const message = (values: Record<string, string>, actor = admin) => {
    const result = validateMemberChange(memberForm(values), actor);
    return 'error' in result ? result.error.message : 'ok';
  };
  assert.equal(message({ operation: 'invite', email: 'not-an-email' }), 'Check the email address.');
  // Any domain may be invited (migration 15); access still comes only from the invitation.
  assert.equal(message({ operation: 'invite', email: 'someone@gmail.com' }), 'ok');
  assert.equal(message({ operation: 'invite', email: 'a@b' }), 'Check the email address.');
  assert.equal(message({ operation: 'grant', email: 'member@sjsu.edu' }), 'Choose an access action.');
  assert.equal(message({ operation: 'set-role', email: 'member@sjsu.edu' }), 'Choose a valid role.');
  assert.equal(message({ operation: 'invite', email: 'member@sjsu.edu', role: 'owner' }), 'Choose a valid role.');
  // Visitor was removed (migration 18): it is no longer a role anyone can be given
  assert.equal(message({ operation: 'invite', email: 'member@sjsu.edu', role: 'visitor' }), 'Choose a valid role.');
  assert.equal(
    message({ operation: 'set-role', email: 'member@sjsu.edu', role: 'visitor', expectedRole: 'editor' }),
    'Choose a valid role.'
  );
  assert.equal(
    message({ operation: 'revoke', email: 'om.shah@sjsu.edu' }),
    'Protected admin accounts cannot be removed.'
  );
  assert.equal(
    message({ operation: 'set-role', email: 'RCC.SJSU@gmail.com', role: 'editor' }),
    'Protected admin accounts must remain Admin.'
  );
  assert.equal(
    message({ operation: 'invite', email: 'om.shah@sjsu.edu', role: 'editor' }),
    'Protected admin accounts must remain Admin.'
  );
  assert.match(message({ operation: 'revoke', email: 'Admin@sjsu.edu' }), /your own access/);
  assert.match(message({ operation: 'set-role', email: 'admin@sjsu.edu', role: 'editor' }), /your own admin role/);
  assert.equal(message({ operation: 'set-role', email: 'admin@sjsu.edu', role: 'admin', expectedRole: 'admin' }), 'ok');
  assert.equal(message({ operation: 'revoke', email: 'member@sjsu.edu', expectedRole: 'editor' }), 'ok');
  assert.equal(message({ operation: 'revoke', email: 'member@sjsu.edu' }), 'Refresh the page and try again.');
});

test('remote pool TLS takes the CA from RCC_DATABASE_CA_CERT when no sslrootcert file is named', () => {
  const remote = 'postgresql://rcc_officer_runtime.projref:pw@aws-0-us-west-1.pooler.supabase.com:5432/postgres';
  const pem = '-----BEGIN CERTIFICATE-----\nAAAA\n-----END CERTIFICATE-----';
  const inline = officerPoolConfig(`${remote}?sslmode=verify-full`, undefined, pem);
  assert.deepEqual(inline.ssl, {
    rejectUnauthorized: true,
    ca: pem,
    servername: 'aws-0-us-west-1.pooler.supabase.com',
  });
  assert.equal(inline.connectionString, remote);
  // Vercel-style single-line values with escaped newlines.
  const escaped = officerPoolConfig(`${remote}?sslmode=verify-full`, undefined, pem.replace(/\n/g, '\\n'));
  assert.equal((escaped.ssl as { ca?: string }).ca, pem);
  // A named file wins over the inline value.
  const file = officerPoolConfig(`${remote}?sslmode=verify-full&sslrootcert=/ca.pem`, () => 'FILE', pem);
  assert.equal((file.ssl as { ca?: string }).ca, 'FILE');
  assert.throws(() => officerPoolConfig(`${remote}?sslmode=verify-full`, undefined, 'not a cert'), /PEM/);
  // Still verify-full only, and never relaxed.
  assert.throws(() => officerPoolConfig(`${remote}?sslmode=require`, undefined, pem), /verify-full/);
});

test('Supabase hosts get the built-in Supabase root CA when none is configured', async () => {
  const { SUPABASE_ROOT_2021_CA } = await import('../lib/officers/supabase-ca');
  const supabase = officerPoolConfig(
    'postgresql://rcc_officer_runtime.projref:pw@aws-0-us-west-1.pooler.supabase.com:5432/postgres?sslmode=verify-full',
    undefined,
    undefined
  );
  assert.equal((supabase.ssl as { ca?: string }).ca, SUPABASE_ROOT_2021_CA);
  assert.equal((supabase.ssl as { rejectUnauthorized?: boolean }).rejectUnauthorized, true);
  assert.match(SUPABASE_ROOT_2021_CA, /^-----BEGIN CERTIFICATE-----\n[\s\S]+\n-----END CERTIFICATE-----\n$/);
  // Other hosts keep Node's default trust store.
  const other = officerPoolConfig(
    'postgresql://rcc_officer_runtime:pw@db.example.com:5432/postgres?sslmode=verify-full',
    undefined,
    undefined
  );
  assert.equal((other.ssl as { ca?: string }).ca, undefined);
  // Look-alike hosts don't count as Supabase.
  const lookalike = officerPoolConfig(
    'postgresql://rcc_officer_runtime:pw@supabase.com.evil.example:5432/postgres?sslmode=verify-full',
    undefined,
    undefined
  );
  assert.equal((lookalike.ssl as { ca?: string }).ca, undefined);
});
