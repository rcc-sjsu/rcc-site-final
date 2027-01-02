// Offline tests for officer writes, uploads, and public listing fallbacks.
// Database access goes through a scripted fake pg client: no network or DB.
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { drizzle } from 'drizzle-orm/node-postgres';
import { DrizzleQueryError } from 'drizzle-orm/errors';
import { MIGRATION_REQUIRED_MESSAGE, persistOfficerForm } from '../lib/officers/form-actions';
import { publicListings } from '../lib/officers/listings';
import {
  deleteListingImage,
  listingImageStoragePath,
  LISTING_IMAGE_MAX_BYTES,
  ListingImageError,
  parseStorageConfig,
} from '../lib/officers/storage';
import { isSameOriginUpload, readUploadForm, UPLOAD_REQUEST_MAX_BYTES } from '../lib/officers/upload';
import {
  changeEditorAccess,
  COVER_IMAGE_MIGRATION_MESSAGE,
  DELETE_MIGRATION_MESSAGE,
  removeListing,
  ROLE_CHANGED_MESSAGE,
  ROLE_MIGRATION_MESSAGE,
  writeListing,
} from '../lib/officers/writes';
import staticEvents, { nextUpcomingEvent } from '../src/app/(public)/events/data/Events';
import { listingToEvent, loadEvents } from '../src/app/(public)/events/data/loadEvents';

type Query = { text: string; values: unknown[]; arrayMode: boolean };
type Responder = (query: Query) => unknown[] | Error;

class FakePgClient {
  readonly queries: Query[] = [];
  constructor(private readonly respond: Responder) {}

  async query(config: { text: string; rowMode?: string }, values: unknown[] = []) {
    const query = { text: config.text, values, arrayMode: config.rowMode === 'array' };
    this.queries.push(query);
    if (/^(begin|commit|rollback)$/.test(query.text.trim())) return { rows: [], rowCount: 0, fields: [] };
    const rows = this.respond(query);
    if (rows instanceof Error) throw rows;
    return { rows, rowCount: rows.length, fields: [] };
  }
}

const globalDatabase = globalThis as { rccOfficerDatabase?: unknown };
const originalDatabaseUrl = process.env.RCC_DATABASE_URL;

function installFakeDatabase(respond: Responder) {
  const client = new FakePgClient(respond);
  process.env.RCC_DATABASE_URL = 'postgresql://rcc_officer_runtime:synthetic@127.0.0.1:5432/postgres';
  globalDatabase.rccOfficerDatabase = drizzle(client as never);
  return client;
}

afterEach(() => {
  delete globalDatabase.rccOfficerDatabase;
  if (originalDatabaseUrl === undefined) delete process.env.RCC_DATABASE_URL;
  else process.env.RCC_DATABASE_URL = originalDatabaseUrl;
});

const isEditorLock = (q: Query) => q.text.includes('from "rcc_editors"') && q.text.includes('for share');
const isPrivilegeCheck = (q: Query) =>
  q.text.includes('has_column_privilege') || q.text.includes('has_table_privilege');
const statements = (client: FakePgClient) => client.queries.map((q) => q.text.replace(/\s+/g, ' ').trim());

const eventValues = {
  kind: 'event' as const,
  title: 'Synthetic event',
  description: '',
  start_date: '2027-02-01',
  end_date: null,
  time_label: '',
  location: '',
  link: '',
  image_url: '',
  published: true,
};
const coverA = 'https://synthetic.supabase.co/storage/v1/object/public/listing-images/event/a.png';
const coverB = 'https://synthetic.supabase.co/storage/v1/object/public/listing-images/event/b.png';

function listingResponder({
  role = 'editor',
  imageGrant = true,
  deleteGrant = true,
  previousImage = '',
  imageStillReferenced = false,
}: {
  role?: string | null;
  imageGrant?: boolean;
  deleteGrant?: boolean;
  previousImage?: string;
  imageStillReferenced?: boolean;
} = {}): Responder {
  return (q) => {
    if (isEditorLock(q)) return role ? [[role]] : [];
    if (q.text.includes('has_table_privilege')) return [{ delete: deleteGrant }];
    if (isPrivilegeCheck(q)) return [{ image_column: imageGrant }];
    if (q.text.includes('insert into public.rcc_listings')) return [{ id: 41 }];
    if (q.text.startsWith('select') && q.text.includes('for update')) return [[previousImage]];
    if (q.text.startsWith('update "rcc_listings"')) return [[7]];
    if (q.text.startsWith('delete from "rcc_listings"')) return [[7, previousImage]];
    if (q.text.startsWith('select') && q.text.includes('"rcc_listings"."image_url" =')) {
      return imageStillReferenced ? [[9]] : [];
    }
    return new Error(`Unexpected query: ${q.text}`);
  };
}

test('listing inserts name image_url only when migration 09 granted it', async () => {
  const granted = installFakeDatabase(listingResponder());
  assert.equal(await writeListing('editor@sjsu.edu', null, { ...eventValues, image_url: coverA }), true);
  const insert = statements(granted).find((text) => text.startsWith('insert into public.rcc_listings'));
  assert.match(
    insert ?? '',
    /\(kind, title, description, start_date, end_date, time_label, location, link, image_url, published\)/
  );
  assert.ok(granted.queries.some((q) => q.values.includes(coverA)));

  const legacy = installFakeDatabase(listingResponder({ imageGrant: false }));
  assert.equal(await writeListing('editor@sjsu.edu', null, eventValues), true);
  const legacyInsert = statements(legacy).find((text) => text.startsWith('insert into public.rcc_listings'));
  assert.match(
    legacyInsert ?? '',
    /\(kind, title, description, start_date, end_date, time_label, location, link, published\)/
  );
  assert.equal(legacyInsert?.includes('image_url'), false);
  assert.equal(statements(legacy).at(-1), 'commit');
});

test('listing saves with a cover image before migration 09 explain the missing migration', async () => {
  const client = installFakeDatabase(listingResponder({ imageGrant: false }));
  const result = await persistOfficerForm(
    () => writeListing('editor@sjsu.edu', null, { ...eventValues, image_url: coverA }),
    'listing'
  );
  assert.deepEqual(result, { message: COVER_IMAGE_MIGRATION_MESSAGE });
  assert.equal(statements(client).at(-1), 'rollback');
  assert.equal(
    statements(client).some((text) => text.startsWith('insert')),
    false
  );
});

test('listing updates skip image_url before migration 09 and keep the stored cover', async () => {
  const client = installFakeDatabase(listingResponder({ imageGrant: false, previousImage: '' }));
  assert.equal(await writeListing('editor@sjsu.edu', 7, eventValues), true);
  const update = statements(client).find((text) => text.startsWith('update "rcc_listings"'));
  assert.equal(update?.includes('image_url'), false);
});

test('unknown roles and non-officers cannot write or delete listings', async () => {
  // 'visitor' stands for a role left over on a database that hasn't run migration 18
  for (const role of ['visitor', null]) {
    const client = installFakeDatabase(listingResponder({ role }));
    assert.equal(await writeListing('someone@sjsu.edu', null, eventValues), false);
    assert.equal(await removeListing('someone@sjsu.edu', 7, 'event'), false);
    assert.equal(
      statements(client).some((text) => /^(insert|update|delete)/.test(text)),
      false,
      `role ${role} must not reach a write statement`
    );
  }
});

test('replacing or deleting a cover releases the old image only when unreferenced', async () => {
  const released: string[] = [];
  const onImageReleased = (url: string) => released.push(url);

  installFakeDatabase(listingResponder({ previousImage: coverA }));
  assert.equal(
    await writeListing('editor@sjsu.edu', 7, { ...eventValues, image_url: coverB }, { onImageReleased }),
    true
  );
  assert.deepEqual(released, [coverA]);

  installFakeDatabase(listingResponder({ previousImage: coverA, imageStillReferenced: true }));
  await writeListing('editor@sjsu.edu', 7, { ...eventValues, image_url: coverB }, { onImageReleased });
  assert.deepEqual(released, [coverA], 'a cover another listing uses must stay');

  installFakeDatabase(listingResponder({ previousImage: coverA }));
  await writeListing('editor@sjsu.edu', 7, { ...eventValues, image_url: coverA }, { onImageReleased });
  assert.deepEqual(released, [coverA], 'an unchanged cover is not released');

  installFakeDatabase(listingResponder({ previousImage: coverB }));
  assert.equal(await removeListing('editor@sjsu.edu', 7, 'event', { onImageReleased }), true);
  assert.deepEqual(released, [coverA, coverB]);
});

test('deleting before migration 08 explains the missing migration', async () => {
  const client = installFakeDatabase(listingResponder({ deleteGrant: false }));
  assert.deepEqual(await persistOfficerForm(() => removeListing('editor@sjsu.edu', 7, 'event'), 'listing'), {
    message: DELETE_MIGRATION_MESSAGE,
  });
  assert.equal(
    statements(client).some((text) => text.startsWith('delete')),
    false
  );
});

function editorResponder({
  admin = true,
  roleGrant = true,
  inserted = true,
  currentRole,
}: { admin?: boolean; roleGrant?: boolean; inserted?: boolean; currentRole?: string } = {}): Responder {
  return (q) => {
    if (isEditorLock(q)) return admin ? [['admin']] : [];
    if (q.text.startsWith('select "id" from "rcc_auth_user"')) return [];
    if (isPrivilegeCheck(q)) return [{ role_column: roleGrant }];
    if (q.text.includes('insert into public.rcc_editors')) return inserted ? [{ email: q.values[0] }] : [];
    if (q.text.startsWith('update "rcc_editors"')) {
      // values: [new role, target email, expected role]
      if (currentRole !== undefined && q.values.at(-1) !== currentRole) return [];
      return [[q.values[1]]];
    }
    if (q.text.startsWith('delete from "rcc_editors"')) return [[q.values[0]]];
    if (q.text.startsWith('select "email" from "rcc_editors"') && q.text.endsWith('for update'))
      return inserted ? [] : [[q.values[0]]];
    if (q.text.startsWith('delete from "rcc_auth_user"')) return [];
    if (q.text.includes('delete from public.rcc_auth_verification')) return [];
    return new Error(`Unexpected query: ${q.text}`);
  };
}

test('invites use explicit columns and work as Editor before migration 07', async () => {
  const legacy = installFakeDatabase(editorResponder({ roleGrant: false }));
  assert.equal(await changeEditorAccess('admin@sjsu.edu', 'New@SJSU.edu', 'invite', 'editor'), true);
  const insert = legacy.queries.find((q) => q.text.includes('insert into public.rcc_editors'));
  assert.match(insert?.text.replace(/\s+/g, ' ') ?? '', /rcc_editors \(email\) values/);
  assert.deepEqual(insert?.values, ['new@sjsu.edu']);

  installFakeDatabase(editorResponder({ roleGrant: false }));
  assert.deepEqual(
    await persistOfficerForm(
      () => changeEditorAccess('admin@sjsu.edu', 'new@sjsu.edu', 'invite', 'admin'),
      'editor access'
    ),
    { message: ROLE_MIGRATION_MESSAGE }
  );
  installFakeDatabase(editorResponder({ roleGrant: false }));
  assert.deepEqual(
    await persistOfficerForm(
      () => changeEditorAccess('admin@sjsu.edu', 'new@sjsu.edu', 'set-role', 'admin'),
      'editor access'
    ),
    { message: ROLE_MIGRATION_MESSAGE }
  );

  const current = installFakeDatabase(editorResponder());
  assert.equal(await changeEditorAccess('admin@sjsu.edu', 'new@sjsu.edu', 'invite', 'admin'), true);
  const currentInsert = current.queries.find((q) => q.text.includes('insert into public.rcc_editors'));
  assert.match(
    currentInsert?.text.replace(/\s+/g, ' ') ?? '',
    /\(email, role\) values .* on conflict \(email\) do nothing/
  );
  assert.deepEqual(currentInsert?.values, ['new@sjsu.edu', 'admin']);
});

test('role changes are compare-and-set, so a stale picker or Undo cannot overwrite a newer role', async () => {
  // Another admin already demoted the member to Editor; a picker that still shows Admin must not write over it.
  const stale = installFakeDatabase(editorResponder({ currentRole: 'editor' }));
  assert.deepEqual(
    await persistOfficerForm(
      () => changeEditorAccess('admin@sjsu.edu', 'member@sjsu.edu', 'set-role', 'editor', 'admin'),
      'editor access'
    ),
    { message: ROLE_CHANGED_MESSAGE }
  );
  const update = stale.queries.find((q) => q.text.startsWith('update "rcc_editors"'));
  assert.match(update?.text ?? '', /"email" = \$\d+ and "rcc_editors"\."role" = \$\d+/);
  assert.deepEqual(update?.values, ['editor', 'member@sjsu.edu', 'admin']);

  installFakeDatabase(editorResponder({ currentRole: 'admin' }));
  assert.equal(await changeEditorAccess('admin@sjsu.edu', 'member@sjsu.edu', 'set-role', 'editor', 'admin'), true);

  // Without the role the admin saw, nothing is written.
  const missing = installFakeDatabase(editorResponder());
  assert.equal(await changeEditorAccess('admin@sjsu.edu', 'member@sjsu.edu', 'set-role', 'editor'), false);
  assert.equal(
    statements(missing).some((text) => text.startsWith('update')),
    false
  );
});

test('inviting an existing member reports it instead of a generic failure', async () => {
  installFakeDatabase(editorResponder({ inserted: false }));
  assert.deepEqual(
    await persistOfficerForm(() => changeEditorAccess('admin@sjsu.edu', 'member@sjsu.edu', 'invite'), 'editor access'),
    { message: 'This email already has access.' }
  );
});

test('member changes require an admin and never touch protected or own accounts', async () => {
  const nonAdmin = installFakeDatabase(editorResponder({ admin: false }));
  assert.equal(await changeEditorAccess('editor@sjsu.edu', 'member@sjsu.edu', 'revoke'), false);
  assert.equal(await changeEditorAccess('editor@sjsu.edu', 'member@sjsu.edu', 'set-role', 'admin'), false);
  assert.equal(await changeEditorAccess('editor@sjsu.edu', 'member@sjsu.edu', 'invite', 'admin'), false);
  assert.equal(
    statements(nonAdmin).some((text) => /^(insert|update|delete)/.test(text)),
    false
  );

  const admin = installFakeDatabase(editorResponder());
  assert.equal(await changeEditorAccess('admin@sjsu.edu', 'om.shah@sjsu.edu', 'revoke'), false);
  assert.equal(await changeEditorAccess('admin@sjsu.edu', 'rcc.sjsu@gmail.com', 'set-role', 'editor'), false);
  assert.equal(await changeEditorAccess('admin@sjsu.edu', 'ADMIN@sjsu.edu', 'revoke'), false);
  assert.equal(await changeEditorAccess('admin@sjsu.edu', 'admin@sjsu.edu', 'set-role', 'editor'), false);
  assert.equal(
    statements(admin).some((text) => /^(insert|update|delete)/.test(text)),
    false
  );

  const revoke = installFakeDatabase(editorResponder());
  assert.equal(await changeEditorAccess('admin@sjsu.edu', 'member@sjsu.edu', 'revoke'), true);
  assert.ok(
    statements(revoke).some((text) => text.startsWith('delete from "rcc_auth_user"')),
    'revoking access deletes the member’s user record (sessions, password and Google links cascade)'
  );
  assert.ok(
    statements(revoke).some((text) => text.includes('delete from public.rcc_auth_verification')),
    'revoking access cancels pending setup and reset links'
  );

  // A removal confirmed from a stale view is refused when the role changed.
  installFakeDatabase((q) => {
    if (isEditorLock(q)) return [['admin']];
    if (q.text.startsWith('delete from "rcc_editors"')) return [];
    if (q.text.startsWith('select "role" from "rcc_editors"')) return [['admin']];
    return new Error(`Unexpected query: ${q.text}`);
  });
  await assert.rejects(
    () => changeEditorAccess('admin@sjsu.edu', 'member@sjsu.edu', 'revoke', 'editor', 'editor'),
    /changed/i
  );
});

test('maps wrapped driver errors to clear messages and logs only the SQLSTATE', async () => {
  const logs: unknown[][] = [];
  const original = console.error;
  console.error = (...args) => {
    logs.push(args);
  };
  const driverError = (code: string) =>
    new DrizzleQueryError(
      'insert into secret',
      ['synthetic-param@sjsu.edu'],
      Object.assign(new Error('permission denied for secret'), { code })
    );
  try {
    assert.deepEqual(
      await persistOfficerForm(async () => {
        throw driverError('42501');
      }, 'listing'),
      { message: MIGRATION_REQUIRED_MESSAGE }
    );
    assert.deepEqual(
      await persistOfficerForm(async () => {
        throw driverError('23505');
      }, 'editor access'),
      { message: 'This email already has access.' }
    );
    assert.match(
      (
        await persistOfficerForm(async () => {
          throw driverError('40001');
        }, 'listing')
      )?.message ?? '',
      /at the same time/
    );
  } finally {
    console.error = original;
  }
  assert.deepEqual(logs, [
    ['Officer listing write failed (42501).'],
    ['Officer editor access write failed (23505).'],
    ['Officer listing write failed (40001).'],
  ]);
  assert.equal(JSON.stringify(logs).includes('synthetic-param'), false);
});

function listingRow(overrides: Record<string, unknown> = {}) {
  const row = {
    id: 3,
    kind: 'event',
    title: 'Synthetic listing',
    description: 'First\n\nSecond',
    start_date: '2027-02-01',
    end_date: null,
    time_label: '5:00–6:00 PM',
    location: 'MLK 225',
    link: 'https://example.com/rsvp',
    image_url: coverA,
    published: true,
    event_details: {},
    ...overrides,
  };
  return [
    row.id,
    row.kind,
    row.title,
    row.description,
    row.start_date,
    row.end_date,
    row.time_label,
    row.location,
    row.link,
    row.image_url,
    row.published,
    row.event_details,
  ];
}

test('public listings drop cover URLs next/image cannot serve and survive database outages', async () => {
  installFakeDatabase(() => [
    listingRow({ id: 1, image_url: 'https://tracker.example/pixel.png' }),
    listingRow({ id: 2, image_url: coverA }),
  ]);
  const rows = await publicListings('event');
  assert.deepEqual(
    rows.map((row) => row.image_url),
    ['', coverA]
  );

  const original = console.error;
  console.error = () => {};
  try {
    installFakeDatabase(() => new Error('connect ECONNREFUSED synthetic-host'));
    assert.deepEqual(await publicListings('opportunity'), []);
    installFakeDatabase(() => new Error('connect ECONNREFUSED synthetic-host'));
    assert.deepEqual(await loadEvents(), staticEvents, 'events fall back to the built-in schedule');
  } finally {
    console.error = original;
  }
});

test('opportunity listings filter by the Pacific date, not the server date', async () => {
  const client = installFakeDatabase(() => []);
  const { queryPublicListings } = await import('../lib/officers/listings');
  // 05:30 UTC on Sept 9 is still Sept 8 in San José.
  await queryPublicListings('opportunity', new Date('2026-09-09T05:30:00Z'));
  assert.ok(client.queries[0].values.includes('2026-09-08'));
});

test('maps event listings defensively from free-form event_details', () => {
  const event = listingToEvent({
    id: 3,
    kind: 'event',
    title: 'Synthetic listing',
    description: 'First\n\nSecond',
    start_date: '2027-02-01',
    end_date: '2027-02-01',
    time_label: '',
    location: '',
    link: 'javascript:alert(1)',
    image_url: 'https://evil.example/cover.png',
    published: true,
    event_details: {
      kind: 'Party' as never,
      highlights: ['One', 2, ''] as never,
      zoomURL: 'javascript:alert(1)',
      team: 5 as never,
      tentative: 'yes' as never,
    },
  });
  assert.ok(event);
  assert.equal(event.id, 'listing-3');
  assert.equal(event.kind, 'Event');
  assert.deepEqual(event.highlights, ['One']);
  assert.equal(event.zoomURL, undefined);
  assert.equal(event.rsvpURL, undefined);
  assert.equal(event.imageURL, undefined);
  assert.equal(event.team, '');
  assert.equal(event.tentative, undefined);
  assert.equal(event.end, undefined, 'a same-day end date is a single-day event');
  assert.deepEqual(event.description, ['First', 'Second']);

  const undated = {
    id: 4,
    kind: 'event' as const,
    title: 'Undated',
    description: '',
    start_date: null,
    end_date: null,
    time_label: '',
    location: '',
    link: '',
    image_url: '',
    published: true,
    event_details: {},
  };
  assert.equal(listingToEvent(undated), null);
  assert.equal(listingToEvent({ ...undated, kind: 'opportunity', start_date: '2027-01-01' }), null);
});

test('picks the next event by Pacific date late in the evening', () => {
  const day = (start: string) => ({ ...staticEvents[0], id: start, start, end: undefined });
  const list = [day('2026-09-08'), day('2026-09-10'), day('2026-09-01')];
  // 10:30 PM Pacific on Sept 8 is already Sept 9 in UTC.
  assert.equal(nextUpcomingEvent(list, new Date('2026-09-09T05:30:00Z'))?.start, '2026-09-08');
  assert.equal(nextUpcomingEvent(list, new Date('2026-09-09T07:30:00Z'))?.start, '2026-09-10');
  assert.equal(nextUpcomingEvent(list, new Date('2026-12-01T00:00:00Z')), undefined);
});

test('parses upload storage configuration without accepting unsafe origins', () => {
  const key = 'synthetic-service-role';
  assert.deepEqual(
    parseStorageConfig({ RCC_SUPABASE_URL: 'https://abc.supabase.co/', RCC_SUPABASE_SERVICE_ROLE_KEY: key }),
    {
      url: 'https://abc.supabase.co',
      serviceRoleKey: key,
      bucket: 'listing-images',
    }
  );
  assert.ok(parseStorageConfig({ RCC_SUPABASE_URL: 'http://127.0.0.1:54321', RCC_SUPABASE_SERVICE_ROLE_KEY: key }));
  for (const url of [
    'http://abc.supabase.co',
    'https://user:pw@abc.supabase.co',
    'https://abc.supabase.co/rest/v1',
    'https://abc.supabase.co/?x=1',
    'not a url',
  ]) {
    assert.equal(parseStorageConfig({ RCC_SUPABASE_URL: url, RCC_SUPABASE_SERVICE_ROLE_KEY: key }), null, url);
  }
  assert.equal(parseStorageConfig({ RCC_SUPABASE_URL: 'https://abc.supabase.co' }), null);
  assert.equal(
    parseStorageConfig({
      RCC_SUPABASE_URL: 'https://abc.supabase.co',
      RCC_SUPABASE_SERVICE_ROLE_KEY: key,
      RCC_SUPABASE_STORAGE_BUCKET: '../other',
    }),
    null
  );
});

test('only deletes stored objects this app uploaded', () => {
  const config = { url: 'https://abc.supabase.co', bucket: 'listing-images' };
  const uuid = '0f8fad5b-d9cb-469f-a165-70867728950e';
  const base = 'https://abc.supabase.co/storage/v1/object/public/listing-images';
  assert.equal(listingImageStoragePath(`${base}/event/${uuid}.png`, config), `event/${uuid}.png`);
  assert.equal(listingImageStoragePath(`${base}/opportunity/${uuid}.avif`, config), `opportunity/${uuid}.avif`);
  for (const url of [
    `https://other.supabase.co/storage/v1/object/public/listing-images/event/${uuid}.png`,
    `https://abc.supabase.co/storage/v1/object/public/ambassadors/event/${uuid}.png`,
    `${base}/event/${uuid}.png?download=1`,
    `${base}/event/../ambassadors/${uuid}.png`,
    `${base}/event/headshot.png`,
    '/images/cover.png',
    '',
  ]) {
    assert.equal(listingImageStoragePath(url, config), null, url);
  }
});

test('rejects cross-site upload requests', () => {
  const allowed = ['https://rcc.example', 'https://www.rcc.example/'];
  const headers = (values: Record<string, string>) => new Headers(values);
  assert.equal(isSameOriginUpload(headers({ origin: 'https://rcc.example' }), allowed), true);
  assert.equal(isSameOriginUpload(headers({ origin: 'https://www.rcc.example' }), allowed), true);
  assert.equal(isSameOriginUpload(headers({}), allowed), true);
  assert.equal(isSameOriginUpload(headers({ 'sec-fetch-site': 'same-origin' }), allowed), true);
  assert.equal(isSameOriginUpload(headers({ origin: 'https://evil.example' }), allowed), false);
  assert.equal(isSameOriginUpload(headers({ origin: 'null' }), allowed), false);
  assert.equal(isSameOriginUpload(headers({ 'sec-fetch-site': 'cross-site' }), allowed), false);
  assert.equal(
    isSameOriginUpload(headers({ origin: 'https://rcc.example', 'sec-fetch-site': 'same-site' }), allowed),
    false
  );
});

async function uploadStatus(request: Request, maxBytes?: number) {
  try {
    await readUploadForm(request, maxBytes);
    return 200;
  } catch (error) {
    assert.ok(error instanceof ListingImageError);
    return error.status;
  }
}

test('bounds upload bodies before buffering them', async () => {
  const form = new FormData();
  form.set('kind', 'event');
  form.set('file', new File([new Uint8Array(32)], 'cover.png', { type: 'image/png' }));
  const valid = new Request('https://rcc.example/api/officers/upload', { method: 'POST', body: form });
  const parsed = await readUploadForm(valid);
  assert.equal(parsed.get('kind'), 'event');
  assert.ok(parsed.get('file') instanceof File);

  assert.equal(
    await uploadStatus(
      new Request('https://rcc.example/u', { method: 'POST', body: 'x', headers: { 'content-type': 'text/plain' } })
    ),
    415
  );
  assert.equal(
    await uploadStatus(
      new Request('https://rcc.example/u', {
        method: 'POST',
        body: 'x',
        headers: {
          'content-type': 'multipart/form-data; boundary=x',
          'content-length': String(UPLOAD_REQUEST_MAX_BYTES + 1),
        },
      })
    ),
    413
  );

  // A streamed body without Content-Length stops at the limit.
  let pulled = 0;
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      pulled += 1;
      if (pulled > 100) controller.close();
      else controller.enqueue(new Uint8Array(1024));
    },
  });
  const streamed = new Request('https://rcc.example/u', {
    method: 'POST',
    body: stream,
    headers: { 'content-type': 'multipart/form-data; boundary=x' },
    duplex: 'half',
  } as RequestInit);
  assert.equal(await uploadStatus(streamed, 4096), 413);
  assert.ok(pulled < 100, 'reading stops once the limit is exceeded');
  assert.ok(LISTING_IMAGE_MAX_BYTES < UPLOAD_REQUEST_MAX_BYTES);
});

test('upload route checks origin before access and requires a signed-in editor', async () => {
  delete process.env.RCC_DATABASE_URL;
  const { POST } = await import('../src/app/api/officers/upload/route');
  const { NextRequest } = await import('next/server');

  const crossSite = await POST(
    new NextRequest('https://rcc.example/api/officers/upload', {
      method: 'POST',
      headers: { origin: 'https://evil.example' },
    })
  );
  assert.equal(crossSite.status, 403);
  assert.equal(crossSite.headers.get('cache-control'), 'no-store');

  const anonymous = await POST(
    new NextRequest('https://rcc.example/api/officers/upload', {
      method: 'POST',
      headers: { origin: 'https://rcc.example' },
    })
  );
  assert.equal(anonymous.status, 401);
});

test('email confirmation without Supabase configuration redirects to the error page', async () => {
  const saved = process.env.NEXT_PUBLIC_SUPABASE_URL;
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  try {
    const { GET } = await import('../src/app/auth/confirm/route');
    const { NextRequest } = await import('next/server');
    for (const query of ['?token_hash=abc&type=email&next=/dashboard', '?token_hash=abc&type=bogus']) {
      let digest = '';
      try {
        await GET(new NextRequest(`https://rcc.example/auth/confirm${query}`));
      } catch (error) {
        digest = String((error as { digest?: unknown }).digest ?? '');
      }
      assert.match(digest, /^NEXT_REDIRECT;[a-z]+;\/error;/, query);
    }
  } finally {
    if (saved !== undefined) process.env.NEXT_PUBLIC_SUPABASE_URL = saved;
  }
});

test('discarding an upload requires the same checks as uploading', async () => {
  delete process.env.RCC_DATABASE_URL;
  const { DELETE } = await import('../src/app/api/officers/upload/route');
  const { NextRequest } = await import('next/server');
  const request = (origin: string) =>
    new NextRequest('https://rcc.example/api/officers/upload', {
      method: 'DELETE',
      headers: { origin, 'content-type': 'application/json' },
      body: JSON.stringify({ url: coverA }),
    });
  assert.equal((await DELETE(request('https://evil.example'))).status, 403);
  assert.equal((await DELETE(request('https://rcc.example'))).status, 401);
});

test('image cleanup never reaches storage for foreign URLs or without configuration', async () => {
  const saved = { ...process.env };
  try {
    delete process.env.RCC_SUPABASE_URL;
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.RCC_SUPABASE_SERVICE_ROLE_KEY;
    assert.equal(await deleteListingImage(coverA), false);

    process.env.RCC_SUPABASE_URL = 'https://abc.supabase.co';
    process.env.RCC_SUPABASE_SERVICE_ROLE_KEY = 'synthetic-service-role';
    const originalFetch = globalThis.fetch;
    let fetched = false;
    globalThis.fetch = (async () => {
      fetched = true;
      return new Response('{}');
    }) as typeof fetch;
    try {
      assert.equal(
        await deleteListingImage('https://other.supabase.co/storage/v1/object/public/listing-images/x.png'),
        false
      );
      assert.equal(await deleteListingImage('/images/cover.png'), false);
    } finally {
      globalThis.fetch = originalFetch;
    }
    assert.equal(fetched, false);
  } finally {
    for (const key of ['RCC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_URL', 'RCC_SUPABASE_SERVICE_ROLE_KEY']) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  }
});
