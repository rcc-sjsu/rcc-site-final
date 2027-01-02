import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { afterEach, test } from 'node:test';
import { drizzle } from 'drizzle-orm/node-postgres';
import {
  ambassadorTeams,
  officerAmbassadors,
  publicAmbassadors,
  removeAmbassador,
  validateAmbassadorDeleteForm,
  validateAmbassadorForm,
  validateAmbassadorStudentName,
  writeAmbassador,
} from '../lib/officers/ambassadors';
import {
  compareSemesters,
  editableSemesters,
  isSemester,
  semesterLabel,
  semesterLimit,
  visibleSemesters,
} from '../lib/officers/semesters';
import { listingImageStoragePath } from '../lib/officers/storage';

type Query = { text: string; values: unknown[] };
type Respond = (query: Query) => unknown[];

const globalDatabase = globalThis as { rccOfficerDatabase?: unknown };
const envKeys = ['RCC_DATABASE_URL', 'RCC_AMBASSADOR_SEMESTER_LIMIT', 'RCC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_URL'];
const originalEnv = Object.fromEntries(envKeys.map((key) => [key, process.env[key]]));

afterEach(() => {
  delete globalDatabase.rccOfficerDatabase;
  for (const key of envKeys) {
    if (originalEnv[key] === undefined) delete process.env[key];
    else process.env[key] = originalEnv[key];
  }
});

function fakeDatabase(respond: Respond) {
  const queries: Query[] = [];
  const client = {
    async query(config: { text: string }, values: unknown[] = []) {
      const text = config.text.replace(/\s+/g, ' ').trim();
      const query = { text, values };
      queries.push(query);
      const rows = /^(begin|commit|rollback)$/.test(text) ? [] : respond(query);
      return { rows, rowCount: rows.length, fields: [] };
    },
  };
  process.env.RCC_DATABASE_URL = 'postgresql://rcc_officer_runtime:synthetic@127.0.0.1:5432/postgres';
  globalDatabase.rccOfficerDatabase = drizzle(client as never);
  return queries;
}

const beforeFall = new Date('2026-08-01T06:59:59Z');
const firstFall = new Date('2026-08-01T07:00:00Z');
const headshot =
  'https://synthetic.supabase.co/storage/v1/object/public/listing-images/ambassador/0f8fad5b-d9cb-469f-a165-70867728950e.png';

const values = {
  fullName: 'Synthetic Student',
  email: 'student@example.test',
  team: 2,
  semester: '2026-fall',
  role: 'Ambassador',
  headshotUrl: headshot,
  linkedinUrl: 'https://www.linkedin.com/in/synthetic-student',
  renameStudent: false,
};
const key = { student: 4, team: 1, semester: '2026-spring' };

function formFrom(fields: Record<string, string>) {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) form.set(name, value);
  return form;
}

function editorResponse(query: Query, role = 'editor') {
  if (query.text.includes('from "rcc_editors"') && query.text.endsWith('for share')) return [[role]];
  if (query.text.includes('has_column_privilege')) return [{ allowed: true }];
}

function failUnexpected(query: Query): never {
  throw new Error(`Unexpected query: ${query.text}`);
}

test('the runner provisions the base tables before hardening and seeding the roster schema', () => {
  const runner = readFileSync(new URL('./migrate-officers.mjs', import.meta.url), 'utf8');
  const ordered = runner.match(/const orderedMigrations = \[([\s\S]*?)\];/)?.[1];
  assert.ok(ordered);
  assert.deepEqual(
    Array.from(ordered.matchAll(/'([^']+\.sql)'/g), (match) => match[1]),
    [
      '04_officer_content.sql',
      '05_officer_email_domains.sql',
      '06_officer_auth_hardening.sql',
      '07_officer_roles.sql',
      '08_officer_listing_delete.sql',
      '09_officer_listing_images.sql',
      '10a_ambassador_base_tables.sql',
      '10_students_column_update.sql',
      '11_ambassador_semesters.sql',
      '12_public_ambassadors_view_readonly.sql',
      '13_public_ambassador_semester_window.sql',
      '14_officer_image_discard.sql',
      '15_officer_any_invited_email.sql',
      '16_contact_rate_limit.sql',
      '17_officer_invitation_binding.sql',
      '18_officer_remove_visitor.sql',
    ]
  );
});

test('pending migrations copy the eleven original teams without importing people or email addresses', () => {
  const pending = [
    '09_officer_listing_images.sql',
    '10a_ambassador_base_tables.sql',
    '10_students_column_update.sql',
    '11_ambassador_semesters.sql',
  ].map((file) => readFileSync(new URL(`../supabase/migrations/${file}`, import.meta.url), 'utf8'));

  for (const sql of pending) {
    assert.doesNotMatch(sql, /insert\s+into\s+public\.(students|ambassadors)\b/i);
    assert.doesNotMatch(sql, /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i);
  }
  const seed = readFileSync(new URL('../supabase/seeds/ambassadors_sp26.sql', import.meta.url), 'utf8');
  const originalTeams = seed.match(/insert into public\.teams \(name, description\)\s+values\s+([\s\S]+?);/i)?.[1];
  const provisionedTeams = pending[3].match(
    /insert into public\.teams \(name, description\)\s+values\s+([\s\S]+?)\s+on conflict \(name\) do nothing;/i
  )?.[1];
  assert.ok(originalTeams);
  assert.equal(originalTeams.split('\n').filter((line) => line.trimStart().startsWith("('")).length, 11);
  assert.equal(provisionedTeams, originalTeams);
});

test('migration 11 exposes only public view columns and replaces runtime grants', () => {
  const migration = readFileSync(
    new URL('../supabase/migrations/11_ambassador_semesters.sql', import.meta.url),
    'utf8'
  ).replace(/\s+/g, ' ');
  const view = migration.match(/create or replace view public\.public_ambassadors_view\b[^;]+;/)?.[0];
  assert.ok(view);
  assert.doesNotMatch(view, /\bstudent_id\b|\blinkedin_url\b|email/i);
  assert.equal(
    view.match(/\bselect (.+?) from\b/)?.[1],
    't.id as team_id, t.name as team_name, t.description as team_description, a.role, a.headshot_url, s.full_name, a.semester'
  );
  assert.ok(migration.includes('grant select on public.public_ambassadors_view to anon, authenticated;'));
  for (const [table, privileges] of [
    ['teams', 'select (id, name, description)'],
    ['students', 'select (id, full_name, preferred_email), insert (full_name, preferred_email), update (full_name)'],
    [
      'ambassadors',
      'select (student, team, semester, role, headshot_url, linkedin_url), insert (student, team, semester, role, headshot_url, linkedin_url), update (team, semester, role, headshot_url, linkedin_url), delete',
    ],
  ]) {
    assert.ok(
      migration.includes(
        `revoke all on public.${table} from rcc_officer_runtime; grant ${privileges} on public.${table} to rcc_officer_runtime;`
      )
    );
  }
});

test('uses the Pacific semester boundary and orders visible and editable semesters newest first', () => {
  assert.deepEqual(visibleSemesters(beforeFall, 4), ['2026-spring', '2025-fall', '2025-spring', '2024-fall']);
  assert.deepEqual(visibleSemesters(firstFall, 4), ['2026-fall', '2026-spring', '2025-fall', '2025-spring']);
  assert.deepEqual(editableSemesters(firstFall, 2), ['2027-spring', '2026-fall', '2026-spring']);
  assert.equal(semesterLabel('2026-spring'), 'Spring 2026');
  assert.equal(semesterLabel('2026-fall'), 'Fall 2026');
  assert.equal(isSemester('2026-fall'), true);
  assert.equal(isSemester('2026-Fall'), false);
  assert.equal(isSemester('26-fall'), false);
  assert.deepEqual(['2027-spring', '2026-fall', '2026-spring'].sort(compareSemesters), [
    '2026-spring',
    '2026-fall',
    '2027-spring',
  ]);
});

test('defaults to four visible semesters and clamps configured integers', () => {
  delete process.env.RCC_AMBASSADOR_SEMESTER_LIMIT;
  assert.equal(semesterLimit(), 4);
  for (const [raw, expected] of [
    ['2.5', 4],
    ['3 semesters', 4],
    ['', 4],
    [' 3 ', 3],
    ['-8', 1],
    ['0', 1],
    ['13', 12],
  ] as const) {
    process.env.RCC_AMBASSADOR_SEMESTER_LIMIT = raw;
    assert.equal(semesterLimit(), expected);
    assert.equal(visibleSemesters(firstFall).length, expected);
  }
});

test('validates create fields and accepted URL hosts', () => {
  process.env.RCC_AMBASSADOR_SEMESTER_LIMIT = '4';
  process.env.RCC_SUPABASE_URL = 'https://synthetic.supabase.co';
  const valid = formFrom({
    ...values,
    renameStudent: 'on',
    email: ' Student@Example.Test ',
    team: '2',
    fullName: ' Synthetic Student ',
  });
  assert.deepEqual(validateAmbassadorForm(valid, firstFall).data, { original: null, values });

  const invalid = formFrom({
    ...values,
    renameStudent: '',
    fullName: 'n'.repeat(121),
    email: 'bad',
    team: '9007199254740992',
    role: 'r'.repeat(81),
    semester: '2025-spring',
    headshotUrl: '/images/portrait.png',
    linkedinUrl: 'https://www.linkedin.com.evil.test/in/student',
  });
  assert.deepEqual(Object.keys(validateAmbassadorForm(invalid, firstFall).error?.fieldErrors ?? {}).sort(), [
    'email',
    'fullName',
    'headshotUrl',
    'linkedinUrl',
    'role',
    'team',
  ]);
  valid.set('headshotUrl', 'https://foreign.supabase.co/storage/v1/object/public/headshots/student.png');
  valid.set('linkedinUrl', 'http://linkedin.com/in/student');
  assert.ok(validateAmbassadorForm(valid, firstFall).error?.fieldErrors?.headshotUrl);
  assert.ok(validateAmbassadorForm(valid, firstFall).error?.fieldErrors?.linkedinUrl);
});

test('allows the next semester but rejects edits and deletes targeting an archived semester', () => {
  process.env.RCC_AMBASSADOR_SEMESTER_LIMIT = '1';
  const edit = formFrom({
    ...values,
    renameStudent: 'on',
    headshotUrl: '',
    email: 'ignored-on-edit',
    team: '2',
    student: '4',
    originalTeam: '1',
    semester: '2027-spring',
    originalSemester: '2026-fall',
  });
  assert.equal(validateAmbassadorForm(edit, firstFall).data?.values.email, null);
  assert.equal(validateAmbassadorForm(edit, firstFall).data?.values.renameStudent, true);
  edit.set('renameStudent', 'true');
  assert.equal(validateAmbassadorForm(edit, firstFall).data?.values.renameStudent, false);
  edit.set('originalSemester', '2026-spring');
  assert.match(validateAmbassadorForm(edit, firstFall).error?.fieldErrors?.originalSemester ?? '', /read-only/);
  edit.set('semester', '2027-fall');
  assert.match(validateAmbassadorForm(edit, firstFall).error?.fieldErrors?.semester ?? '', /read-only/);
  assert.match(
    validateAmbassadorDeleteForm(formFrom({ student: '4', team: '1', semester: '2026-spring' }), firstFall).error
      ?.message ?? '',
    /read-only/
  );
});

const adminOnlyRename = 'Only admins can rename a person across all semesters.';
const confirmRename = 'This name is shared across semesters. Tick “Rename everywhere” to change it.';

test('validates shared-name changes and case/whitespace-insensitive existing identities', () => {
  const edit = { operation: 'edit', fullName: 'New Name', storedName: 'Old Name' } as const;
  assert.equal(validateAmbassadorStudentName({ ...edit, role: 'admin', renameStudent: true }), undefined);
  assert.equal(
    validateAmbassadorStudentName({ ...edit, role: 'editor', renameStudent: true })?.fieldErrors?.fullName,
    adminOnlyRename
  );
  assert.equal(
    validateAmbassadorStudentName({ ...edit, role: 'admin', renameStudent: false })?.fieldErrors?.fullName,
    confirmRename
  );
  assert.equal(
    validateAmbassadorStudentName({ ...edit, role: 'editor', renameStudent: false })?.fieldErrors?.fullName,
    confirmRename
  );
  assert.equal(
    validateAmbassadorStudentName({ ...edit, fullName: 'Old Name', role: 'editor', renameStudent: false }),
    undefined
  );
  assert.equal(
    validateAmbassadorStudentName({ operation: 'create', fullName: '  OLD\t NAME ', storedName: 'Old Name' }),
    undefined
  );
  assert.equal(
    validateAmbassadorStudentName({ operation: 'create', fullName: 'New Name', storedName: 'Old Name' })?.fieldErrors
      ?.fullName,
    'This email belongs to Old Name. Use that name, or ask an admin to rename them.'
  );
});

test('creator checks grants, reuses an existing student, and explicitly inserts ambassador columns', async () => {
  const queries = fakeDatabase((query) => {
    if (query.text.startsWith('select id, full_name from public.students'))
      return [{ id: '4', full_name: values.fullName }];
    if (query.text.startsWith('insert into public.ambassadors')) return [];
    return editorResponse(query) ?? failUnexpected(query);
  });

  assert.deepEqual(await writeAmbassador('Editor@sjsu.edu', null, values), { data: null });
  assert.deepEqual(queries[1].values, ['editor@sjsu.edu']);
  assert.match(queries[1].text, /for share$/);
  assert.match(queries[2].text, /has_sequence_privilege/);
  assert.match(queries[3].text, /lower\(btrim\(preferred_email\)\) = \$1/);
  assert.deepEqual(queries[3].values, [values.email]);
  assert.match(
    queries[4].text,
    /insert into public.ambassadors \(student, team, semester, role, headshot_url, linkedin_url\)/
  );
  assert.deepEqual(queries[4].values, ['4', 2, '2026-fall', 'Ambassador', headshot, values.linkedinUrl]);
  assert.equal(queries.at(-1)?.text, 'commit');
});

test('creates a student using only allowed insert columns and handles a concurrent insert', async () => {
  let lookedUp = false;
  const queries = fakeDatabase((query) => {
    if (query.text.startsWith('select id, full_name from public.students')) {
      if (lookedUp) return [{ id: '4', full_name: values.fullName }];
      lookedUp = true;
      return [];
    }
    if (query.text.startsWith('insert into public.students')) return [];
    if (query.text.startsWith('insert into public.ambassadors')) return [];
    return editorResponse(query, 'admin') ?? failUnexpected(query);
  });
  await writeAmbassador('admin@sjsu.edu', null, values);
  assert.match(
    queries[4].text,
    /^insert into public.students \(full_name, preferred_email\) values \(\$1, \$2\) on conflict \(preferred_email\) do nothing returning id, full_name$/
  );
  assert.deepEqual(queries[4].values, [values.fullName, values.email]);
  assert.equal(queries[6].values[0], '4');
});

test('rejects an existing email with a mismatched name before writing', async () => {
  const queries = fakeDatabase((query) => {
    if (query.text.startsWith('select id, full_name from public.students'))
      return [{ id: '4', full_name: 'Stored Name' }];
    return editorResponse(query) ?? failUnexpected(query);
  });
  const result = await writeAmbassador('editor@sjsu.edu', null, values);
  assert.equal(
    result.error?.fieldErrors?.fullName,
    'This email belongs to Stored Name. Use that name, or ask an admin to rename them.'
  );
  assert.ok(queries.every(({ text }) => !/^(insert|update|delete) /.test(text)));
});

test('rejects unknown roles (a leftover visitor before migration 18) or missing write grants before reading or changing a student', async () => {
  const visitor = fakeDatabase((query) => editorResponse(query, 'visitor') ?? failUnexpected(query));
  await assert.rejects(writeAmbassador('visitor@sjsu.edu', null, values), /Editors and admins/);
  await assert.rejects(removeAmbassador('visitor@sjsu.edu', key), /Editors and admins/);
  assert.equal(visitor.length, 6);
  assert.ok(visitor.every(({ text }) => !text.includes('public.students') && !text.includes('public.ambassadors')));

  const missing = fakeDatabase((query) =>
    query.text.includes('has_column_privilege')
      ? [{ allowed: false }]
      : (editorResponse(query) ?? failUnexpected(query))
  );
  await assert.rejects(removeAmbassador('editor@sjsu.edu', key), /migration 11/);
  assert.equal(missing.at(-1)?.text, 'rollback');
});

test('updates the old composite key and rolls back on a duplicate destination', async () => {
  const queries = fakeDatabase((query) => {
    if (query.text.startsWith('select a.headshot_url')) return [{ headshot_url: headshot, full_name: values.fullName }];
    if (query.text.startsWith('update public.ambassadors')) return [];
    return editorResponse(query) ?? failUnexpected(query);
  });
  assert.deepEqual(await writeAmbassador('editor@sjsu.edu', key, { ...values, headshotUrl: null }), { data: headshot });
  assert.match(queries[3].text, /student = \$1 and team = \$2 and semester = \$3 for update of a, s$/);
  assert.deepEqual(queries[4].values, [2, '2026-fall', 'Ambassador', null, values.linkedinUrl, 4, 1, '2026-spring']);
  assert.equal(queries[5].text, 'commit');

  const duplicate = fakeDatabase((query) => {
    if (query.text.startsWith('select a.headshot_url')) return [{ headshot_url: headshot, full_name: 'Old Name' }];
    if (query.text.startsWith('update public.ambassadors'))
      throw Object.assign(new Error('duplicate'), { code: '23505' });
    return editorResponse(query, 'admin') ?? failUnexpected(query);
  });
  await assert.rejects(
    writeAmbassador('admin@sjsu.edu', key, { ...values, renameStudent: true }),
    /already an ambassador on that team/
  );
  assert.equal(duplicate.at(-1)?.text, 'rollback');
  assert.ok(duplicate.every(({ text }) => !text.startsWith('update public.students')));
});

test('checks the transactional role and rename flag before updating either row', async () => {
  for (const [role, renameStudent, message] of [
    ['editor', true, adminOnlyRename],
    ['admin', false, confirmRename],
    ['admin', true, undefined],
  ] as const) {
    const queries = fakeDatabase((query) => {
      if (query.text.startsWith('select a.headshot_url')) return [{ headshot_url: headshot, full_name: 'Old Name' }];
      if (query.text.startsWith('update ')) return [];
      return editorResponse(query, role) ?? failUnexpected(query);
    });
    const result = await writeAmbassador('officer@sjsu.edu', key, { ...values, renameStudent });
    assert.equal(result.error?.fieldErrors?.fullName, message);
    if (message) {
      assert.ok(queries.every(({ text }) => !text.startsWith('update ')));
    } else {
      assert.deepEqual(result, { data: null });
      assert.match(queries[4].text, /^update public.ambassadors /);
      assert.match(queries[5].text, /^update public.students set full_name = \$1 where id = \$2$/);
      assert.deepEqual(queries[5].values, [values.fullName, key.student]);
    }
  }
});

test('deletes only the ambassador row and releases its previous image after commit', async () => {
  const queries = fakeDatabase((query) => {
    if (query.text.startsWith('delete from public.ambassadors')) return [{ headshot_url: headshot }];
    return editorResponse(query) ?? failUnexpected(query);
  });
  assert.equal(await removeAmbassador('editor@sjsu.edu', key), headshot);
  assert.match(
    queries[3].text,
    /^delete from public.ambassadors where student = \$1 and team = \$2 and semester = \$3 returning headshot_url$/
  );
  assert.equal(queries[4].text, 'commit');

  const bucket = { url: 'https://synthetic.supabase.co', bucket: 'listing-images' };
  assert.match(listingImageStoragePath(headshot, bucket) ?? '', /^ambassador\//);
  assert.equal(listingImageStoragePath(headshot.replace('synthetic', 'foreign'), bucket), null);
});

test('distinguishes public migration requirements from errors and missing configuration', async () => {
  for (const code of ['42703', '42501']) {
    fakeDatabase(() => {
      throw Object.assign(new Error('synthetic database error'), { code });
    });
    await assert.rejects(officerAmbassadors('2026-spring'), /migration 11/);
    assert.deepEqual(await publicAmbassadors('2026-spring'), { status: 'unmigrated' });
  }
  for (const code of ['42P01', '08006']) {
    fakeDatabase(() => {
      throw Object.assign(new Error('synthetic database error'), { code });
    });
    assert.deepEqual(await publicAmbassadors('2026-spring'), { status: 'error' });
  }
  delete process.env.RCC_DATABASE_URL;
  assert.deepEqual(await publicAmbassadors('2026-spring'), { status: 'error' });
});

test('selects a populated public semester without querying private fields and preserves seeded images', async () => {
  process.env.RCC_AMBASSADOR_SEMESTER_LIMIT = '2';
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://synthetic.supabase.co';
  const [current, previous] = visibleSemesters();
  const base = {
    fullName: 'Synthetic Student',
    role: 'Ambassador',
    headshotUrl: 'seed.jpeg',
    linkedinUrl: null,
    teamId: '2',
    teamName: 'Team',
    teamDescription: null,
  };
  const queries = fakeDatabase((query) => {
    if (query.text.startsWith('select id, name, description')) return [{ id: '2', name: 'Team', description: null }];
    return [
      { ...base, semester: previous },
      { ...base, semester: current, fullName: 'Current Student' },
    ];
  });
  assert.deepEqual(await ambassadorTeams(), [{ id: 2, name: 'Team', description: null }]);
  const result = await publicAmbassadors(previous);
  assert.equal(result.status, 'ok');
  assert.equal(result.semester, previous);
  assert.deepEqual(result.semesters, [current, previous]);
  assert.deepEqual(result.members, [
    {
      ...base,
      teamId: 2,
      headshotUrl: 'https://synthetic.supabase.co/storage/v1/object/public/headshots/seed.jpeg',
    },
  ]);
  for (const requested of ['1900-spring', 'bad-semester', '']) {
    const clamped = await publicAmbassadors(requested);
    assert.equal(clamped.status, 'ok');
    assert.equal(clamped.semester, current);
    assert.equal(clamped.members[0]?.fullName, 'Current Student');
  }
  assert.deepEqual(queries[1].values, [current, previous]);
  assert.doesNotMatch(queries[1].text, /email|phone|select \*/);
});

test('preserves an explicitly requested empty visible semester and uses the newest populated default', async () => {
  process.env.RCC_AMBASSADOR_SEMESTER_LIMIT = '2';
  const [current, previous] = visibleSemesters();
  fakeDatabase(() => [
    {
      semester: previous,
      fullName: 'Previous Student',
      role: 'Ambassador',
      headshotUrl: null,
      linkedinUrl: null,
      teamId: '2',
      teamName: 'Team',
      teamDescription: null,
    },
  ]);
  assert.deepEqual(await publicAmbassadors(current), {
    status: 'ok',
    semesters: [current, previous],
    semester: current,
    members: [],
  });
  const defaultRoster = await publicAmbassadors('');
  assert.equal(defaultRoster.status, 'ok');
  assert.deepEqual(defaultRoster.semesters, [previous]);
  assert.equal(defaultRoster.semester, previous);
  assert.equal(defaultRoster.members[0]?.fullName, 'Previous Student');

  fakeDatabase(() => []);
  assert.deepEqual(await publicAmbassadors(''), { status: 'ok', semesters: [current], semester: current, members: [] });
  assert.deepEqual(await publicAmbassadors(previous), {
    status: 'ok',
    semesters: [previous],
    semester: previous,
    members: [],
  });
});
