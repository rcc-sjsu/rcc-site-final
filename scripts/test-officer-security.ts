import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, createHmac } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { SignJWT, exportJWK, generateKeyPair } from 'jose';
import pg from 'pg';

interface EmbeddedPostgresInstance {
  initialise(): Promise<void>;
  start(): Promise<void>;
  stop(): Promise<void>;
}

type EmbeddedPostgresConstructor = new (options: {
  databaseDir: string;
  user: string;
  password: string;
  port: number;
  persistent: boolean;
  autoRehydrateSymlinks: boolean;
  onLog?: () => void;
}) => EmbeddedPostgresInstance;

const PG_PORT = Number(process.env.RCC_TEST_PG_PORT ?? 55435);
const APP_ORIGIN = process.env.RCC_TEST_ORIGIN ?? 'http://localhost:55436';
const TEST_SECRET = 'synthetic-test-secret-only-never-use-in-prod-9f21c8e4';
const GOOGLE_CLIENT_ID = 'synthetic-google-client-id.apps.googleusercontent.com';
const GOOGLE_CLIENT_SECRET = 'synthetic-google-client-secret';
const EMBEDDED_PG_MODULE = process.env.RCC_EMBEDDED_POSTGRES_PATH;

function base64UrlSha256(value: string) {
  return createHash('sha256').update(value).digest('base64url');
}

function hmacCooldownKey(email: string, secret: string) {
  return createHmac('sha256', secret).update('rcc-auth-email:').update(email).digest('hex');
}

async function runMigrateScript(mode: 'initial' | 'harden' | 'auto', migrationUrl: string, firstAdmin?: string) {
  return await new Promise<string>((resolve, reject) => {
    const child = spawn(process.execPath, ['scripts/migrate-officers.mjs', mode], {
      cwd: process.cwd(),
      env: {
        NODE_ENV: process.env.NODE_ENV ?? 'test',
        PATH: process.env.PATH ?? '',
        RCC_MIGRATION_DATABASE_URL: migrationUrl,
        ...(firstAdmin ? { RCC_FIRST_ADMIN_EMAIL: firstAdmin } : {}),
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stderr = '';
    let stdout = '';
    child.stdout.on('data', (chunk) => {
      stdout += String(chunk);
    });
    child.stderr.on('data', (chunk) => {
      stderr += String(chunk);
    });
    child.on('exit', (code) => {
      if (code === 0) resolve(stdout.trim());
      else reject(new Error(`migrate-officers.mjs ${mode} exited ${code}: ${stderr.trim()}`));
    });
  });
}

async function expectPgError(fn: () => Promise<unknown>, label: string) {
  let threw = false;
  try {
    await fn();
  } catch {
    threw = true;
  }
  assert.equal(threw, true, `Expected Postgres error for: ${label}`);
}

async function runCrossInstanceWorker() {
  const endpoint = process.argv[3];
  const email = process.argv[4];
  const clientIp = process.argv[5];
  let sentCount = 0;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (url === 'https://api.resend.com/emails') {
      sentCount += 1;
      return Response.json({ id: 'synthetic-worker' }, { status: 200 });
    }
    throw new Error(`Unexpected fetch in worker: ${url}`);
  }) as typeof fetch;

  const { POST } = await import('../src/app/api/auth/[...all]/route');
  const body =
    endpoint === 'sign-in/magic-link'
      ? { email, callbackURL: '/dashboard/set-password' }
      : endpoint === 'request-password-reset'
        ? { email, redirectTo: '/dashboard/sign-in?reset=1' }
        : { email };

  const res = await POST(
    new Request(`${process.env.BETTER_AUTH_URL}/api/auth/${endpoint}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: process.env.BETTER_AUTH_URL!,
        'x-real-ip': clientIp,
      },
      body: JSON.stringify(body),
    })
  );
  console.log(JSON.stringify({ status: res.status, sentCount }));
  const { officerDatabase } = await import('../lib/officers/db');
  await officerDatabase().$client.end();
}

async function runWorkerPair(
  endpoint: 'sign-in/magic-link' | 'request-password-reset' | 'send-verification-email',
  emails: [string, string],
  ips: [string, string],
  env: Record<string, string>
) {
  const runOne = (email: string, ip: string) =>
    new Promise<{ status: number; sentCount: number }>((resolve, reject) => {
      const child = spawn(
        process.execPath,
        ['run', 'scripts/test-officer-security.ts', '--worker', endpoint, email, ip],
        {
          cwd: process.cwd(),
          env: { NODE_ENV: process.env.NODE_ENV ?? 'test', PATH: process.env.PATH ?? '', ...env },
          stdio: ['ignore', 'pipe', 'pipe'],
        }
      );
      let stdout = '';
      let stderr = '';
      child.stdout.on('data', (d) => {
        stdout += String(d);
      });
      child.stderr.on('data', (d) => {
        stderr += String(d);
      });
      child.on('exit', (code) => {
        if (code !== 0) return reject(new Error(`Worker exited ${code}: ${stderr.trim()}`));
        const line = stdout.trim().split('\n').at(-1);
        if (!line) return reject(new Error('Worker produced no JSON output'));
        resolve(JSON.parse(line) as { status: number; sentCount: number });
      });
    });

  return Promise.all([runOne(emails[0], ips[0]), runOne(emails[1], ips[1])]);
}

async function main() {
  if (process.argv[2] === '--worker') {
    await runCrossInstanceWorker();
    return;
  }
  const { default: EmbeddedPostgres } = (await import(
    EMBEDDED_PG_MODULE ? pathToFileURL(EMBEDDED_PG_MODULE).href : 'embedded-postgres'
  )) as {
    default: EmbeddedPostgresConstructor;
  };

  const dbDir = await mkdtemp(join(tmpdir(), 'rcc-phase1-sec-pg-'));
  const pgInstance = new EmbeddedPostgres({
    databaseDir: dbDir,
    user: 'postgres',
    password: 'synthetic-owner-password',
    port: PG_PORT,
    persistent: false,
    autoRehydrateSymlinks: true,
    onLog: () => {},
  });

  const ownerUri = `postgresql://postgres:synthetic-owner-password@127.0.0.1:${PG_PORT}/postgres`;
  const runtimeUri = `postgresql://rcc_officer_runtime:synthetic-runtime-password@127.0.0.1:${PG_PORT}/postgres`;

  await pgInstance.initialise();
  await pgInstance.start();

  const owner = new pg.Client({ connectionString: ownerUri });
  const runtime = new pg.Client({ connectionString: runtimeUri });
  const originalFetch = globalThis.fetch;

  try {
    await owner.connect();
    await owner.query('create role anon; create role authenticated; create role service_role;');
    for (const migration of [
      '00_students.sql',
      '01_ambassadors.sql',
      '02_public_ambassadors_view.sql',
      '04_officer_content.sql',
      '05_officer_email_domains.sql',
    ]) {
      await owner.query(await readFile(join(process.cwd(), 'supabase/migrations', migration), 'utf8'));
    }

    // Seed legacy plaintext reset verification + legacy rate-limit path before running harden.
    await owner.query(
      `insert into public.rcc_auth_verification (id, identifier, value, "expiresAt", "createdAt", "updatedAt")
       values ('legacy-ver-1', 'reset-password:legacy-raw-token', 'legacy-user', now() + interval '10 minutes', now(), now())`
    );
    await owner.query(
      `insert into public.rcc_auth_rate_limit (id, key, count, "lastRequest")
       values ('legacy-rl-1', '198.51.100.1|/reset-password/legacy-raw-token', 1, 1700000000000)`
    );

    // Verify initial migration flow cleanly on a fresh database first (before cluster role exists on main DB).
    await owner.query('create database rcc_initial_check');
    const initialOwnerUri = `postgresql://postgres:synthetic-owner-password@127.0.0.1:${PG_PORT}/rcc_initial_check`;
    await runMigrateScript('initial', initialOwnerUri, 'initial-admin@sjsu.edu');
    const initialVerify = new pg.Client({ connectionString: initialOwnerUri });
    await initialVerify.connect();
    const initialAdmins = await initialVerify.query(`select email, role from public.rcc_editors order by email`);
    // Migration 07 seeds the protected admins alongside RCC_FIRST_ADMIN_EMAIL.
    assert.deepEqual(initialAdmins.rows, [
      { email: 'initial-admin@sjsu.edu', role: 'admin' },
      { email: 'om.shah@sjsu.edu', role: 'admin' },
      { email: 'rcc.sjsu@gmail.com', role: 'admin' },
    ]);
    await initialVerify.end();
    await owner.query('drop database rcc_initial_check');
    await owner.query('drop role rcc_officer_runtime');

    // Now verify harden mode on main DB cleans legacy rows and enforces check constraint.
    await runMigrateScript('harden', ownerUri);

    const legacyVerCount = await owner.query(
      `select count(*)::int as c from public.rcc_auth_verification where identifier like 'reset-password:%'`
    );
    assert.equal(legacyVerCount.rows[0].c, 0, 'legacy plaintext reset verification must be removed');
    const legacyRlCount = await owner.query(
      `select count(*)::int as c from public.rcc_auth_rate_limit where key like '%|/reset-password/%'`
    );
    assert.equal(legacyRlCount.rows[0].c, 0, 'legacy reset rate-limit key must be removed');

    await expectPgError(
      () =>
        owner.query(
          `insert into public.rcc_auth_verification (id, identifier, value, "expiresAt", "createdAt", "updatedAt")
           values ('bad-plain', 'reset-password:plain', 'u1', now() + interval '5 minutes', now(), now())`
        ),
      'plaintext reset-password identifier check constraint'
    );

    await owner.query(`alter role rcc_officer_runtime login password 'synthetic-runtime-password'`);
    await owner.query(`insert into public.rcc_editors (email, role) values ('admin@sjsu.edu', 'admin')`);
    await runtime.connect();

    // -----------------------------------------------------------------------
    // 3. Role separation, RLS, and least-privilege grants
    // -----------------------------------------------------------------------
    const { officerDatabase } = await import('../lib/officers/db');
    const { writeListing, removeListing, changeEditorAccess } = await import('../lib/officers/writes');

    process.env.RCC_DATABASE_URL = ownerUri;
    assert.throws(() => officerDatabase(), /rcc_officer_runtime/, 'owner URI must be rejected by officerDatabase()');
    const overriddenRole = new URL(ownerUri);
    overriddenRole.username = 'rcc_officer_runtime';
    overriddenRole.searchParams.set('user', 'postgres');
    process.env.RCC_DATABASE_URL = overriddenRole.href;
    assert.throws(() => officerDatabase(), /rcc_officer_runtime/, 'query username overrides must be rejected');

    process.env.RCC_DATABASE_URL = runtimeUri;
    assert.doesNotThrow(() => officerDatabase(), 'runtime URI must be accepted');

    // Allowed runtime writes & writes.ts helpers
    const invitedOk = await changeEditorAccess('admin@sjsu.edu', 'editor1@sjsu.edu', 'invite');
    assert.equal(invitedOk, true, 'admin should invite editor');
    const nonAdminInvite = await changeEditorAccess('editor1@sjsu.edu', 'editor2@sjsu.edu', 'invite');
    assert.equal(nonAdminInvite, false, 'non-admin must not invite editor');

    const listingCreated = await writeListing('editor1@sjsu.edu', null, {
      kind: 'event',
      title: 'Synthetic Security Review',
      description: 'Verification event',
      start_date: '2027-02-01',
      end_date: null,
      time_label: '5:00 PM',
      location: 'SJSU',
      link: 'https://example.com',
      published: false,
    });
    assert.equal(listingCreated, true, 'invited editor should create listing');

    const listingRow = await runtime.query(`select id, title from public.rcc_listings limit 1`);
    assert.equal(listingRow.rows.length, 1);
    const listingUpdated = await writeListing('editor1@sjsu.edu', listingRow.rows[0].id, {
      kind: 'event',
      title: 'Synthetic Security Review Updated',
      description: 'Updated',
      start_date: '2027-02-01',
      end_date: null,
      time_label: '5:00 PM',
      location: 'SJSU',
      link: 'https://example.com',
      published: true,
    });
    assert.equal(listingUpdated, true, 'invited editor should update listing');

    // Migrations 08 and 09: listing deletes and cover images through the helpers
    const releasedImages: string[] = [];
    const coverA = 'https://synthetic.supabase.co/storage/v1/object/public/listing-images/event/a.png';
    const coverB = 'https://synthetic.supabase.co/storage/v1/object/public/listing-images/event/b.png';
    const scratchValues = {
      kind: 'event' as const,
      title: 'Synthetic Scratch Listing',
      description: '',
      start_date: '2027-03-01',
      end_date: null,
      time_label: '',
      location: '',
      link: '',
      image_url: coverA,
      published: false,
    };
    assert.equal(await writeListing('editor1@sjsu.edu', null, scratchValues), true, 'editor can save a cover image');
    const scratch = await runtime.query(`select id, image_url from public.rcc_listings where title = $1`, [
      scratchValues.title,
    ]);
    assert.equal(scratch.rows[0].image_url, coverA);
    assert.equal(
      await writeListing(
        'editor1@sjsu.edu',
        scratch.rows[0].id,
        { ...scratchValues, image_url: coverB },
        { onImageReleased: (url) => releasedImages.push(url) }
      ),
      true
    );
    assert.deepEqual(releasedImages, [coverA], 'replacing a cover releases the unreferenced previous image');
    assert.equal(
      await removeListing('editor1@sjsu.edu', scratch.rows[0].id, 'event', {
        onImageReleased: (url) => releasedImages.push(url),
      }),
      true,
      'editor can delete a listing'
    );
    assert.deepEqual(releasedImages, [coverA, coverB], 'deleting a listing releases its cover image');

    // Visitor was removed (migration 18): the database refuses the role outright
    await expectPgError(
      () => owner.query(`update public.rcc_editors set role = 'visitor' where email = 'editor1@sjsu.edu'`),
      'visitor role on rcc_editors'
    );
    await expectPgError(
      () => owner.query(`insert into public.rcc_editors (email, role) values ('visitor@sjsu.edu', 'visitor')`),
      'inviting a visitor'
    );

    // Protected admins and self-lockout are rejected by the helpers
    assert.equal(await changeEditorAccess('admin@sjsu.edu', 'om.shah@sjsu.edu', 'revoke'), false);
    assert.equal(
      await changeEditorAccess('admin@sjsu.edu', 'rcc.sjsu@gmail.com', 'set-role', 'editor', 'admin'),
      false
    );
    assert.equal(await changeEditorAccess('admin@sjsu.edu', 'admin@sjsu.edu', 'revoke'), false);
    assert.equal(await changeEditorAccess('admin@sjsu.edu', 'admin@sjsu.edu', 'set-role', 'editor', 'admin'), false);
    assert.equal(await changeEditorAccess('editor1@sjsu.edu', 'editor2@sjsu.edu', 'invite', 'admin'), false);

    // Denied privileges for rcc_officer_runtime
    await expectPgError(
      () => runtime.query(`update public.rcc_listings set event_details = '{"bad":true}'::jsonb`),
      'UPDATE event_details on rcc_listings'
    );
    await expectPgError(
      () =>
        runtime.query(
          `insert into public.rcc_listings (kind, title, start_date, event_details) values ('event', 'x', '2027-01-01', '{}'::jsonb)`
        ),
      'INSERT event_details on rcc_listings'
    );
    await expectPgError(
      () => runtime.query(`insert into public.rcc_editors (email, role) values ('not-an-email', 'editor')`),
      'INSERT malformed email on rcc_editors'
    );
    await expectPgError(
      () => runtime.query(`insert into public.rcc_editors (email, role) values ('Mixed@Example.com', 'editor')`),
      'INSERT non-normalized email on rcc_editors'
    );
    await expectPgError(
      () => runtime.query(`update public.rcc_editors set email = 'changed@sjsu.edu'`),
      'UPDATE email on rcc_editors'
    );
    await expectPgError(
      () => runtime.query(`update public.rcc_editors set role = 'editor' where email = 'om.shah@sjsu.edu'`),
      'demoting a protected admin'
    );
    await expectPgError(
      () => runtime.query(`update public.rcc_editors set role = 'superuser' where email = 'editor1@sjsu.edu'`),
      'unknown role on rcc_editors'
    );
    const delProtected = await runtime.query(
      `delete from public.rcc_editors where email in ('om.shah@sjsu.edu', 'rcc.sjsu@gmail.com') returning email`
    );
    assert.equal(delProtected.rows.length, 0, 'RLS must block deleting protected admin rows');
    // Runtime may delete only users whose address has no invitation (migration 17).
    await runtime.query('begin');
    try {
      const deletedUsers = await runtime.query(`delete from public.rcc_auth_user returning email`);
      const invited = await owner.query(`select email from public.rcc_editors`);
      const invitedSet = new Set(invited.rows.map((row: { email: string }) => row.email));
      for (const row of deletedUsers.rows as Array<{ email: string }>) {
        assert.equal(invitedSet.has(row.email), false, 'runtime must not delete an invited officer user');
      }
    } finally {
      await runtime.query('rollback');
    }
    await expectPgError(
      () => runtime.query(`delete from public.rcc_auth_email_cooldown`),
      'DELETE on rcc_auth_email_cooldown'
    );
    await expectPgError(() => runtime.query(`select * from public.students`), 'SELECT on students');
    // Migration 11 lets the runtime read teams (for the ambassador picker) but never change them.
    await runtime.query(`select id, name, description from public.teams`);
    await expectPgError(() => runtime.query(`insert into public.teams (name) values ('x')`), 'INSERT on teams');
    await expectPgError(() => runtime.query(`delete from public.teams`), 'DELETE on teams');
    // Ambassador rows are managed by editors, but a roster row can't be re-pointed at another student,
    // and student records expose only name + email (no phone, pronouns, discord, etc.).
    await runtime.query(`select student, team, semester, role, headshot_url, linkedin_url from public.ambassadors`);
    await expectPgError(
      () => runtime.query(`update public.ambassadors set student = student`),
      'UPDATE student on ambassadors'
    );
    await expectPgError(() => runtime.query(`select phone from public.students`), 'SELECT phone on students');
    await expectPgError(() => runtime.query(`delete from public.students`), 'DELETE on students');
    await expectPgError(
      () => runtime.query(`select * from public.public_ambassadors_view`),
      'SELECT on public_ambassadors_view'
    );
    await expectPgError(() => runtime.query(`create table public.should_fail (id int)`), 'CREATE TABLE in public');
    await expectPgError(() => runtime.query(`create role rogue_role`), 'CREATE ROLE');

    const nonRuntimeGrants = await owner.query(
      `select grantee, table_name, privilege_type
       from information_schema.role_table_grants
       where table_schema = 'public'
         and table_name like 'rcc_%'
         and grantee in ('PUBLIC', 'anon', 'authenticated', 'service_role')`
    );
    assert.equal(nonRuntimeGrants.rows.length, 0, 'PUBLIC/anon/authenticated/service_role must have zero grants');

    // Migration 17: sign-in state is bound to the current invitation.
    assert.equal(await changeEditorAccess('admin@sjsu.edu', 'race@example.org', 'invite', 'editor'), true);
    const insertRaceUser = (id: string) =>
      owner.query(
        `insert into public.rcc_auth_user (id, name, email, "emailVerified", "createdAt", "updatedAt")
         values ($1, 'Race', 'race@example.org', true, now(), now())`,
        [id]
      );
    await insertRaceUser('race-user');
    const insertCredential = (id: string, userId = 'race-user') =>
      runtime.query(
        `insert into public.rcc_auth_account (id, "accountId", "providerId", "userId", password, "createdAt", "updatedAt")
         values ($1, $2, 'credential', $2, 'hash', now(), now())`,
        [id, userId]
      );
    const insertSession = (id: string, userId = 'race-user') =>
      runtime.query(
        `insert into public.rcc_auth_session (id, "expiresAt", token, "createdAt", "updatedAt", "userId")
         values ($1, now() + interval '1 hour', $1, now(), now(), $2)`,
        [id, userId]
      );
    await insertSession('race-session-1');
    await insertCredential('race-cred-1');
    // The runtime role can't delete the user record of someone who has access.
    assert.equal(
      (await runtime.query(`delete from public.rcc_auth_user where email = 'race@example.org'`)).rowCount,
      0,
      'runtime cannot delete an invited officer user'
    );
    // An unused setup link is retired once a password exists.
    await owner.query(
      `insert into public.rcc_auth_verification (id, identifier, value, "expiresAt", "createdAt", "updatedAt")
       values ('race-link', 'magic-link:hash', '{"type":"magic-link","email":"Race@Example.org"}', now() + interval '15 minutes', now(), now())`
    );
    await runtime.query(`update public.rcc_auth_account set password = 'hash2' where id = 'race-cred-1'`);
    assert.equal(
      (await owner.query(`select 1 from public.rcc_auth_verification where id = 'race-link'`)).rows.length,
      0,
      'setting or resetting a password retires outstanding setup links'
    );
    await owner.query(
      `insert into public.rcc_auth_verification (id, identifier, value, "expiresAt", "createdAt", "updatedAt")
       values ('race-reset', 'hashed-reset-token', 'race-user', now() + interval '15 minutes', now(), now())`
    );
    assert.equal(await changeEditorAccess('admin@sjsu.edu', 'race@example.org', 'revoke', 'editor', 'editor'), true);
    for (const [table, where] of [
      ['rcc_auth_user', `id = 'race-user'`],
      ['rcc_auth_account', `"userId" = 'race-user'`],
      ['rcc_auth_session', `"userId" = 'race-user'`],
      ['rcc_auth_verification', `id = 'race-reset'`],
    ]) {
      assert.equal(
        (await owner.query(`select 1 from public.${table} where ${where}`)).rows.length,
        0,
        `revoke removes ${table} rows`
      );
    }
    // In-flight writes for the old user landing after revocation fail on the foreign key.
    await expectPgError(() => insertSession('race-session-2'), 'session after revocation');
    await expectPgError(() => insertCredential('race-cred-2'), 'password after revocation');
    assert.equal(
      (await runtime.query(`update public.rcc_auth_account set password = 'x' where "userId" = 'race-user'`)).rowCount,
      0,
      'password update after revocation changes nothing'
    );
    // A user row created while the address had no access (a request that was in flight
    // during revocation) is wiped by the next invitation, so nothing carries over.
    await insertRaceUser('race-stale');
    await owner.query(
      `insert into public.rcc_auth_session (id, "expiresAt", token, "createdAt", "updatedAt", "userId")
       values ('race-stale-session', now() + interval '1 hour', 'race-stale-session', now(), now(), 'race-stale')`
    );
    assert.equal(await changeEditorAccess('admin@sjsu.edu', 'race@example.org', 'invite', 'editor'), true);
    assert.equal(
      (await owner.query(`select 1 from public.rcc_auth_user where email = 'race@example.org'`)).rows.length,
      0,
      'invite starts from a clean slate'
    );
    assert.equal(
      (await owner.query(`select 1 from public.rcc_auth_session where id = 'race-stale-session'`)).rows.length,
      0,
      'invite removes sessions left from before'
    );
    await expectPgError(() => insertSession('race-session-3'), 'old user session after re-invite');
    // Inviting an address that already has access must not touch its account.
    await insertRaceUser('race-user-2');
    await expectPgError(
      () => changeEditorAccess('admin@sjsu.edu', 'race@example.org', 'invite', 'editor'),
      'duplicate invite'
    );
    assert.equal(
      (await owner.query(`select 1 from public.rcc_auth_user where id = 'race-user-2'`)).rows.length,
      1,
      'duplicate invite keeps the current account'
    );
    assert.equal(await changeEditorAccess('admin@sjsu.edu', 'race@example.org', 'revoke', 'editor', 'editor'), true);

    // Upgrade path: a database at migration 16 gets exactly 17 and 18, then nothing more; its Visitors become Editors.
    await owner.query('create database rcc_upgrade_check');
    const upgradeUri = `postgresql://postgres:synthetic-owner-password@127.0.0.1:${PG_PORT}/rcc_upgrade_check`;
    const upgradeClient = new pg.Client({ connectionString: upgradeUri });
    await upgradeClient.connect();
    const runnerSource = await readFile(join(process.cwd(), 'scripts/migrate-officers.mjs'), 'utf8');
    const ordered = [...runnerSource.matchAll(/'(\d+a?_[a-z0-9_]+\.sql)'/g)].map((match) => match[1]);
    const upTo16 = [...new Set(ordered)].filter((name) => !name.startsWith('17_') && !name.startsWith('18_'));
    for (const migration of ['00_students.sql', '01_ambassadors.sql', '02_public_ambassadors_view.sql', ...upTo16]) {
      await upgradeClient.query(await readFile(join(process.cwd(), 'supabase/migrations', migration), 'utf8'));
    }
    await upgradeClient.query(
      `insert into public.rcc_auth_user (id, name, email, "emailVerified", "createdAt", "updatedAt")
       values ('upgrade-admin', 'Om', 'om.shah@sjsu.edu', true, now(), now())`
    );
    await upgradeClient.query(
      `insert into public.rcc_editors (email, role) values ('old.visitor@sjsu.edu', 'visitor')`
    );
    await upgradeClient.end();
    assert.equal(
      await runMigrateScript('auto', upgradeUri),
      'Applied migrations: 17_officer_invitation_binding.sql, 18_officer_remove_visitor.sql',
      'a database at 16 gets only migrations 17 and 18'
    );
    assert.equal(await runMigrateScript('auto', upgradeUri), 'Database is already up to date.');
    const upgraded = new pg.Client({ connectionString: upgradeUri });
    await upgraded.connect();
    assert.deepEqual(
      (await upgraded.query(`select role from public.rcc_editors where email = 'old.visitor@sjsu.edu'`)).rows,
      [{ role: 'editor' }],
      'migration 18 turns Visitors into Editors'
    );
    await upgraded.end();
    await owner.query('drop database rcc_upgrade_check');

    // -----------------------------------------------------------------------
    // Setup Better Auth + Synthetic Google JWKS/Token + Resend Spy
    // -----------------------------------------------------------------------
    process.env.BETTER_AUTH_URL = APP_ORIGIN;
    process.env.BETTER_AUTH_SECRET = TEST_SECRET;
    process.env.RCC_GOOGLE_CLIENT_ID = GOOGLE_CLIENT_ID;
    process.env.RCC_GOOGLE_CLIENT_SECRET = GOOGLE_CLIENT_SECRET;
    process.env.RCC_AUTH_TRUSTED_IP_HEADER = 'x-real-ip';
    process.env.RESEND_API_KEY = 'synthetic-resend-key';
    process.env.RCC_AUTH_EMAIL_FROM = 'RCC Auth <no-reply@example.test>';

    const { privateKey, publicKey } = await generateKeyPair('RS256');
    const otherKeyPair = await generateKeyPair('RS256');
    const publicJwk = await exportJWK(publicKey);
    publicJwk.kid = 'synthetic-key-1';
    publicJwk.alg = 'RS256';
    publicJwk.use = 'sig';

    let nextGoogleTokenPayload: Record<string, unknown> = {};
    let useWrongSigningKey = false;
    const sentEmails: Array<{ to: string[]; subject: string; text: string }> = [];

    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url === 'https://www.googleapis.com/oauth2/v3/certs') {
        return Response.json({ keys: [publicJwk] }, { status: 200 });
      }
      if (url === 'https://oauth2.googleapis.com/token') {
        const signer = useWrongSigningKey ? otherKeyPair.privateKey : privateKey;
        const idToken = await new SignJWT(nextGoogleTokenPayload)
          .setProtectedHeader({ alg: 'RS256', kid: 'synthetic-key-1' })
          .sign(signer);
        return Response.json({
          access_token: 'synthetic-access-token',
          token_type: 'Bearer',
          expires_in: 3600,
          id_token: idToken,
          scope: 'openid email profile',
        });
      }
      if (url === 'https://api.resend.com/emails') {
        sentEmails.push(JSON.parse(String(init?.body)));
        return Response.json({ id: `synthetic-${sentEmails.length}` }, { status: 200 });
      }
      return originalFetch(input, init);
    }) as typeof fetch;

    const { verifiedGoogleOfficerEmail } = await import('../lib/officers/google-identity');
    const { getOfficerAuth } = await import('../lib/officers/auth');
    const { GET: authGET, POST: authPOST } = await import('../src/app/api/auth/[...all]/route');

    const callAuth = (req: Request) => (req.method === 'GET' ? authGET(req) : authPOST(req));

    // -----------------------------------------------------------------------
    // 1. Google profile validation + direct ID-token denial
    // -----------------------------------------------------------------------
    // Any verified Google address that matches the mapped email is accepted
    // here; the rcc_editors invitation list decides who may actually sign in.
    assert.equal(
      verifiedGoogleOfficerEmail(
        { email: 'Officer@SJSU.EDU', email_verified: true, hd: 'SJSU.EDU' },
        'officer@sjsu.edu'
      ),
      'officer@sjsu.edu'
    );
    assert.equal(
      verifiedGoogleOfficerEmail({ email: 'RCC.SJSU@gmail.com', email_verified: true }, 'rcc.sjsu@gmail.com'),
      'rcc.sjsu@gmail.com'
    );
    assert.equal(
      verifiedGoogleOfficerEmail(
        { email: 'someone@company.com', email_verified: true, hd: 'company.com' },
        'someone@company.com'
      ),
      'someone@company.com'
    );
    assert.equal(verifiedGoogleOfficerEmail({ email: 'a@gmail.com', email_verified: true }, 'b@gmail.com'), undefined);
    assert.equal(
      verifiedGoogleOfficerEmail(
        { email: 'officer@sjsu.edu', email_verified: 'true', hd: 'sjsu.edu' },
        'officer@sjsu.edu'
      ),
      undefined
    );

    // Deny direct ID-token sign-in path
    const directIdTokenSignIn = await callAuth(
      new Request(`${APP_ORIGIN}/api/auth/sign-in/social`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: APP_ORIGIN, 'x-real-ip': '198.51.100.10' },
        body: JSON.stringify({ provider: 'google', idToken: { token: 'synthetic.jwt.token' } }),
      })
    );
    assert.equal(directIdTokenSignIn.status, 404, 'direct idToken sign-in must be denied');

    let oauthIpCounter = 110;
    async function runGoogleOAuthFlow(
      claims: Record<string, unknown>,
      opts?: { linkCookie?: string; wrongKey?: boolean }
    ) {
      const clientIp = `198.51.100.${oauthIpCounter++}`;
      const startRes = await callAuth(
        new Request(`${APP_ORIGIN}/api/auth/${opts?.linkCookie ? 'link-social' : 'sign-in/social'}`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Origin: APP_ORIGIN,
            'x-real-ip': clientIp,
            ...(opts?.linkCookie ? { Cookie: opts.linkCookie } : {}),
          },
          body: JSON.stringify({
            provider: 'google',
            callbackURL: '/dashboard',
            errorCallbackURL: '/dashboard/sign-in',
            disableRedirect: true,
          }),
        })
      );
      assert.equal(startRes.status, 200);
      const startBody = (await startRes.json()) as { url: string };
      const authUrl = new URL(startBody.url);
      const state = authUrl.searchParams.get('state');
      assert.ok(state, 'OAuth state expected');
      const setCookies = startRes.headers.getSetCookie();
      const stateCookie = setCookies.map((c) => c.split(';')[0]).join('; ');
      const combinedCookie = [opts?.linkCookie, stateCookie].filter(Boolean).join('; ');

      const nowSec = Math.floor(Date.now() / 1000);
      nextGoogleTokenPayload = {
        iss: 'https://accounts.google.com',
        aud: GOOGLE_CLIENT_ID,
        iat: nowSec,
        exp: nowSec + 300,
        sub: 'google-sub-default',
        ...claims,
      };
      useWrongSigningKey = Boolean(opts?.wrongKey);

      const cbRes = await callAuth(
        new Request(`${APP_ORIGIN}/api/auth/callback/google?code=synthetic-code&state=${encodeURIComponent(state)}`, {
          method: 'GET',
          headers: { Cookie: combinedCookie, 'x-real-ip': clientIp },
        })
      );
      useWrongSigningKey = false;
      return cbRes;
    }

    // Reject unverified email, uninvited email, wrong aud, wrong key
    const unverifiedCb = await runGoogleOAuthFlow({
      email: 'editor1@sjsu.edu',
      email_verified: false,
      hd: 'sjsu.edu',
      sub: 'sub-unverified',
    });
    assert.ok(unverifiedCb.headers.get('location')?.includes('error=officer_identity_not_allowed'));

    const uninvitedCb = await runGoogleOAuthFlow({
      email: 'outsider@sjsu.edu',
      email_verified: true,
      hd: 'sjsu.edu',
      sub: 'sub-outsider',
    });
    assert.ok(uninvitedCb.headers.get('location')?.includes('error=officer_identity_not_allowed'));

    // An invited address Google doesn't host can't create its account through Google:
    // a former holder of a reassigned mailbox could still have it "verified" there.
    assert.equal(await changeEditorAccess('admin@sjsu.edu', 'outside.officer@example.org', 'invite', 'editor'), true);
    const outsideCb = await runGoogleOAuthFlow({
      email: 'outside.officer@example.org',
      email_verified: true,
      sub: 'sub-outside',
    });
    assert.ok(outsideCb.headers.get('location')?.includes('error'), 'non-Google mailbox must enroll by email first');
    const outsideUsers = await owner.query(
      `select 1 from public.rcc_auth_user where email = 'outside.officer@example.org'`
    );
    assert.equal(outsideUsers.rows.length, 0, 'no account created');

    // Any invited address may sign in: a personal Google account with no hd claim works once invited.
    const uninvitedPersonalCb = await runGoogleOAuthFlow({
      email: 'friend.officer@gmail.com',
      email_verified: true,
      sub: 'sub-personal',
    });
    assert.ok(uninvitedPersonalCb.headers.get('location')?.includes('error=officer_identity_not_allowed'));
    assert.equal(await changeEditorAccess('admin@sjsu.edu', 'friend.officer@gmail.com', 'invite', 'editor'), true);
    const personalCb = await runGoogleOAuthFlow({
      email: 'friend.officer@gmail.com',
      email_verified: true,
      sub: 'sub-personal',
    });
    assert.equal(personalCb.headers.get('location'), '/dashboard', 'invited personal Google account signs in');
    const unverifiedPersonalCb = await runGoogleOAuthFlow({
      email: 'friend.officer@gmail.com',
      email_verified: false,
      sub: 'sub-personal-unverified',
    });
    assert.ok(unverifiedPersonalCb.headers.get('location')?.includes('error=officer_identity_not_allowed'));

    const wrongAudCb = await runGoogleOAuthFlow({
      email: 'editor1@sjsu.edu',
      email_verified: true,
      hd: 'sjsu.edu',
      aud: 'other-client.apps.googleusercontent.com',
      sub: 'sub-wrong-aud',
    });
    assert.ok(wrongAudCb.headers.get('location')?.includes('error=officer_identity_not_allowed'));

    const wrongKeyCb = await runGoogleOAuthFlow(
      { email: 'editor1@sjsu.edu', email_verified: true, hd: 'sjsu.edu', sub: 'sub-wrong-key' },
      { wrongKey: true }
    );
    assert.ok(wrongKeyCb.headers.get('location')?.includes('error=officer_identity_not_allowed'));

    // Invited campus Google user succeeds
    const validCampusCb = await runGoogleOAuthFlow({
      email: 'editor1@sjsu.edu',
      email_verified: true,
      hd: 'sjsu.edu',
      sub: 'sub-editor1',
      name: 'Editor One',
    });
    assert.equal(validCampusCb.headers.get('location'), '/dashboard');
    const editor1Cookie = validCampusCb.headers
      .getSetCookie()
      .map((c) => c.split(';')[0])
      .join('; ');
    assert.ok(editor1Cookie.includes('better-auth.session_token='), 'session cookie must be issued');

    // Direct ID-token link path must also be denied even with authenticated session
    const directIdTokenLink = await callAuth(
      new Request(`${APP_ORIGIN}/api/auth/link-social`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: APP_ORIGIN,
          Cookie: editor1Cookie,
          'x-real-ip': '198.51.100.12',
        },
        body: JSON.stringify({ provider: 'google', idToken: { token: 'synthetic.jwt.token' } }),
      })
    );
    assert.equal(directIdTokenLink.status, 404, 'direct idToken link-social must be denied');

    // Returning sub claiming a different invited email must be rejected
    await changeEditorAccess('admin@sjsu.edu', 'editor2@sjsu.edu', 'invite');
    const reassignedEmailCb = await runGoogleOAuthFlow({
      email: 'editor2@sjsu.edu',
      email_verified: true,
      hd: 'sjsu.edu',
      sub: 'sub-editor1',
    });
    assert.ok(reassignedEmailCb.headers.get('location')?.includes('error=officer_identity_not_allowed'));

    // Revoking editor1 deletes their session and blocks returning Google sign-in
    assert.equal(await changeEditorAccess('admin@sjsu.edu', 'editor1@sjsu.edu', 'revoke'), true);
    const revokedSessionRes = await callAuth(
      new Request(`${APP_ORIGIN}/api/auth/get-session`, { headers: { Cookie: editor1Cookie } })
    );
    assert.equal(await revokedSessionRes.json(), null, 'revoked editor session must be invalidated');
    const revokedReturningCb = await runGoogleOAuthFlow({
      email: 'editor1@sjsu.edu',
      email_verified: true,
      hd: 'sjsu.edu',
      sub: 'sub-editor1',
    });
    assert.ok(revokedReturningCb.headers.get('location')?.includes('error=officer_identity_not_allowed'));
    await changeEditorAccess('admin@sjsu.edu', 'editor1@sjsu.edu', 'invite');

    // Exact rcc.sjsu@gmail.com exception: rejected before invitation, accepted after invitation.
    // Migration 07 seeds it as a protected admin, so remove it as the owner first.
    await owner.query(`delete from public.rcc_editors where email = 'rcc.sjsu@gmail.com'`);
    const uninvitedGmailCb = await runGoogleOAuthFlow({
      email: 'rcc.sjsu@gmail.com',
      email_verified: true,
      sub: 'sub-rcc-gmail',
    });
    assert.ok(uninvitedGmailCb.headers.get('location')?.includes('error=officer_identity_not_allowed'));

    assert.equal(await changeEditorAccess('admin@sjsu.edu', 'rcc.sjsu@gmail.com', 'invite', 'admin'), true);
    const invitedGmailCb = await runGoogleOAuthFlow({
      email: 'rcc.sjsu@gmail.com',
      email_verified: true,
      sub: 'sub-rcc-gmail',
      name: 'RCC Shared',
    });
    assert.equal(invitedGmailCb.headers.get('location'), '/dashboard');

    // Unverified local officer account must not sign in or implicitly link via Google OAuth
    await changeEditorAccess('admin@sjsu.edu', 'unverified-local@sjsu.edu', 'invite');
    await owner.query(
      `insert into public.rcc_auth_user (id, name, email, "emailVerified", "createdAt", "updatedAt")
       values ('unverified-local-id', 'Unverified Local', 'unverified-local@sjsu.edu', false, now(), now())`
    );
    const unverifiedLocalOAuthCb = await runGoogleOAuthFlow({
      email: 'unverified-local@sjsu.edu',
      email_verified: true,
      hd: 'sjsu.edu',
      sub: 'sub-unverified-local',
    });
    assert.ok(unverifiedLocalOAuthCb.headers.get('location')?.includes('error='));

    // -----------------------------------------------------------------------
    // 2. Atomic recipient throttling across instances + IP limits + generic outcomes
    // -----------------------------------------------------------------------
    await changeEditorAccess('admin@sjsu.edu', 'setup-user@sjsu.edu', 'invite');
    await changeEditorAccess('admin@sjsu.edu', 'worker-setup@sjsu.edu', 'invite');
    await changeEditorAccess('admin@sjsu.edu', 'worker-verify@sjsu.edu', 'invite');
    await changeEditorAccess('admin@sjsu.edu', 'worker-reset@sjsu.edu', 'invite');
    const { hashPassword } = await import('better-auth/crypto');
    const workerPwHash = await hashPassword('Worker-Strong-Password-1!');
    await owner.query(
      `insert into public.rcc_auth_user (id, name, email, "emailVerified", "createdAt", "updatedAt")
       values
         ('worker-verify-id', 'Worker Verify', 'worker-verify@sjsu.edu', false, now(), now()),
         ('worker-reset-id', 'Worker Reset', 'worker-reset@sjsu.edu', true, now(), now())`
    );
    await owner.query(
      `insert into public.rcc_auth_account (id, "accountId", "providerId", "userId", password, "createdAt", "updatedAt")
       values ('worker-reset-cred', 'worker-reset-id', 'credential', 'worker-reset-id', $1, now(), now())`,
      [workerPwHash]
    );

    // Uninvited address gets generic 200 and sends 0 emails
    const uninvitedMagic = await callAuth(
      new Request(`${APP_ORIGIN}/api/auth/sign-in/magic-link`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: APP_ORIGIN, 'x-real-ip': '198.51.100.20' },
        body: JSON.stringify({ email: 'not-invited@sjsu.edu', callbackURL: '/dashboard/set-password' }),
      })
    );
    assert.equal(uninvitedMagic.status, 200);
    assert.equal(sentEmails.length, 0);

    // Concurrent setup requests with mixed case / different IPs: only 1 email sent
    const setupResponses = await Promise.all([
      callAuth(
        new Request(`${APP_ORIGIN}/api/auth/sign-in/magic-link`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Origin: APP_ORIGIN, 'x-real-ip': '198.51.100.21' },
          body: JSON.stringify({ email: 'Setup-User@SJSU.EDU', callbackURL: '/dashboard/set-password' }),
        })
      ),
      callAuth(
        new Request(`${APP_ORIGIN}/api/auth/sign-in/magic-link`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Origin: APP_ORIGIN, 'x-real-ip': '198.51.100.22' },
          body: JSON.stringify({ email: 'setup-user@sjsu.edu', callbackURL: '/dashboard/set-password' }),
        })
      ),
      callAuth(
        new Request(`${APP_ORIGIN}/api/auth/sign-in/magic-link`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Origin: APP_ORIGIN, 'x-real-ip': '198.51.100.23' },
          body: JSON.stringify({ email: 'SETUP-USER@sjsu.edu', callbackURL: '/dashboard/set-password' }),
        })
      ),
    ]);
    for (const res of setupResponses) assert.equal(res.status, 200);
    assert.equal(sentEmails.length, 1, 'concurrent setup requests across IPs must send exactly 1 email');

    // Self-requested setup links stay short-lived, even if a client asks for
    // the invitation lifetime; only the server's invite call gets a week and
    // retires the address's earlier links.
    const linkExpiries = async (email: string) =>
      (
        await owner.query<{ secs: number }>(
          `select extract(epoch from "expiresAt" - now())::int as secs from public.rcc_auth_verification
           where identifier like 'magic-link:%' and strpos(lower(value), $1) > 0 order by "expiresAt"`,
          [`"email":"${email}"`]
        )
      ).rows.map((row) => row.secs);
    assert.ok((await linkExpiries('setup-user@sjsu.edu')).every((secs) => secs <= 15 * 60));
    await owner.query(`insert into public.rcc_editors (email, role) values ('invite-ttl@sjsu.edu', 'editor')`);
    const clientInvite = await callAuth(
      new Request(`${APP_ORIGIN}/api/auth/sign-in/magic-link`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: APP_ORIGIN, 'x-real-ip': '198.51.100.24' },
        body: JSON.stringify({ email: 'invite-ttl@sjsu.edu', metadata: { invite: true } }),
      })
    );
    assert.equal(clientInvite.status, 200);
    const afterClientInvite = await linkExpiries('invite-ttl@sjsu.edu');
    assert.equal(afterClientInvite.length, 1);
    assert.ok(afterClientInvite[0] <= 15 * 60, 'an HTTP client must not extend a setup link');
    await getOfficerAuth().api.signInMagicLink({
      body: { email: 'invite-ttl@sjsu.edu', metadata: { invite: true } },
      headers: new Headers({ origin: APP_ORIGIN }),
    });
    const afterServerInvite = await linkExpiries('invite-ttl@sjsu.edu');
    assert.equal(afterServerInvite.length, 1, 'a new invitation retires earlier setup links');
    assert.ok(afterServerInvite[0] > 6 * 24 * 60 * 60, 'invitation links last a week');
    // the client's request was emailed (the server's falls inside the recipient cooldown); keep later counts as before
    const inviteEmails = sentEmails.splice(1);
    assert.equal(inviteEmails.length, 1);
    assert.match(inviteEmails[0].text, /expires in 1[45] minutes/);
    await owner.query(`delete from public.rcc_auth_verification where strpos(lower(value), '"invite-ttl@') > 0`);
    await owner.query(`delete from public.rcc_editors where email = 'invite-ttl@sjsu.edu'`);

    // Endpoints the officer UI never calls are closed at the route, whatever the session.
    for (const [method, path] of [
      ['POST', 'send-verification-email'],
      ['POST', 'unlink-account'],
      ['POST', 'update-user'],
      ['POST', 'sign-up/email'],
      ['POST', 'change-email'],
      ['POST', 'delete-user'],
      ['GET', 'list-accounts'],
      ['GET', 'list-sessions'],
      ['POST', 'get-session'],
      ['POST', 'sign-out/'],
      ['POST', 'sign-out%2F'],
      ['POST', '%75nlink-account'],
    ] as const) {
      const res = await callAuth(
        new Request(`${APP_ORIGIN}/api/auth/${path}`, {
          method,
          headers: {
            'Content-Type': 'application/json',
            Origin: APP_ORIGIN,
            Cookie: editor1Cookie,
            'x-real-ip': '198.51.100.99',
          },
          body:
            method === 'POST'
              ? JSON.stringify({ providerId: 'google', email: 'x@example.com', password: 'x'.repeat(16), name: 'x' })
              : undefined,
        })
      );
      assert.equal(res.status, 404, `${method} /api/auth/${path} must be closed`);
    }

    // Old-style magic links are answered with a redirect and never redeem the token.
    const legacyMagic = await callAuth(
      new Request(`${APP_ORIGIN}/api/auth/magic-link/verify?token=anything`, { method: 'GET' })
    );
    assert.equal(legacyMagic.status, 303);
    assert.equal(legacyMagic.headers.get('location'), '/dashboard/sign-in?error=LINK_REPLACED');
    assert.equal(legacyMagic.headers.get('set-cookie'), null);

    // Cross-instance verification: two independent Better Auth OS processes sharing Postgres
    const workerEnv: Record<string, string> = {
      BETTER_AUTH_URL: APP_ORIGIN,
      BETTER_AUTH_SECRET: TEST_SECRET,
      RCC_DATABASE_URL: runtimeUri,
      RCC_GOOGLE_CLIENT_ID: GOOGLE_CLIENT_ID,
      RCC_GOOGLE_CLIENT_SECRET: GOOGLE_CLIENT_SECRET,
      RCC_AUTH_TRUSTED_IP_HEADER: 'x-real-ip',
      RESEND_API_KEY: 'synthetic-resend-key',
      RCC_AUTH_EMAIL_FROM: 'RCC Auth <no-reply@example.test>',
    };

    for (const [endpoint, emails, ips] of [
      ['sign-in/magic-link', ['Worker-Setup@SJSU.EDU', 'worker-setup@sjsu.edu'], ['198.51.100.201', '198.51.100.202']],
      [
        'request-password-reset',
        ['Worker-Reset@SJSU.EDU', 'worker-reset@sjsu.edu'],
        ['198.51.100.205', '198.51.100.206'],
      ],
    ] as const) {
      const results = await runWorkerPair(endpoint, [emails[0], emails[1]], [ips[0], ips[1]], workerEnv);
      assert.equal(results[0].status, 200);
      assert.equal(results[1].status, 200);
      assert.equal(
        results[0].sentCount + results[1].sentCount,
        1,
        `cross-instance ${endpoint} must send exactly 1 email across two processes`
      );
    }

    // Repeated request-password-reset from different IP for same normalized recipient stays generic 200 and throttled
    const repeatedResetDiffIp = await callAuth(
      new Request(`${APP_ORIGIN}/api/auth/request-password-reset`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: APP_ORIGIN, 'x-real-ip': '198.51.100.207' },
        body: JSON.stringify({ email: 'WORKER-RESET@sjsu.edu', redirectTo: '/dashboard/sign-in?reset=1' }),
      })
    );
    assert.equal(repeatedResetDiffIp.status, 200);
    assert.equal(sentEmails.length, 1, 'repeated password reset from different IP must remain throttled');

    // Cross-flow cooldown check (same recipient across setup -> verification/reset)
    const { queueOfficerAuthEmail } = await import('../lib/officers/auth-mail');
    await Promise.all([
      queueOfficerAuthEmail({
        email: '  SETUP-USER@sjsu.edu ',
        secret: TEST_SECRET,
        kind: 'setup',
        siteUrl: APP_ORIGIN,
        url: `${APP_ORIGIN}/dashboard/sign-in`,
      }),
      queueOfficerAuthEmail({
        email: 'setup-user@sjsu.edu',
        secret: TEST_SECRET,
        kind: 'reset',
        siteUrl: APP_ORIGIN,
        url: `${APP_ORIGIN}/dashboard/sign-in`,
      }),
    ]);
    assert.equal(sentEmails.length, 1, 'cooldown must hold across independent callers/flows');

    // Expire cooldown in DB and verify next send works
    await owner.query(
      `update public.rcc_auth_email_cooldown set available_at = now() - interval '1 second' where recipient = $1`,
      [hmacCooldownKey('setup-user@sjsu.edu', TEST_SECRET)]
    );

    // Seed unverified user to test send-verification-email throttling & IP rate limit
    const unverifiedUserId = 'synthetic-unverified-1';
    await owner.query(`insert into public.rcc_editors (email, role) values ('verify-user@sjsu.edu', 'editor')`);
    await owner.query(
      `insert into public.rcc_auth_user (id, name, email, "emailVerified", "createdAt", "updatedAt")
       values ($1, 'Verify User', 'verify-user@sjsu.edu', false, now(), now())`,
      [unverifiedUserId]
    );
    // The standalone resend endpoint is closed; it must not send anything.
    const verifyRes1 = await callAuth(
      new Request(`${APP_ORIGIN}/api/auth/send-verification-email`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: APP_ORIGIN, 'x-real-ip': '198.51.100.30' },
        body: JSON.stringify({ email: 'Verify-User@SJSU.EDU' }),
      })
    );
    assert.equal(verifyRes1.status, 404);
    assert.equal(sentEmails.length, 1, 'closed verification endpoint sends nothing');

    // IP limit on /request-password-reset (3 per 60s per IP)
    for (let i = 0; i < 3; i++) {
      const r = await callAuth(
        new Request(`${APP_ORIGIN}/api/auth/request-password-reset`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Origin: APP_ORIGIN, 'x-real-ip': '198.51.100.40' },
          body: JSON.stringify({ email: `unknown-${i}@sjsu.edu`, redirectTo: '/dashboard/sign-in?reset=1' }),
        })
      );
      assert.equal(r.status, 200);
    }
    const ipLimitedReset = await callAuth(
      new Request(`${APP_ORIGIN}/api/auth/request-password-reset`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: APP_ORIGIN, 'x-real-ip': '198.51.100.40' },
        body: JSON.stringify({ email: 'unknown-4@sjsu.edu', redirectTo: '/dashboard/sign-in?reset=1' }),
      })
    );
    assert.equal(ipLimitedReset.status, 429, '4th request from same IP must hit Better Auth IP rate limit');

    // Different IP still gets generic 200
    const diffIpReset = await callAuth(
      new Request(`${APP_ORIGIN}/api/auth/request-password-reset`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: APP_ORIGIN, 'x-real-ip': '198.51.100.41' },
        body: JSON.stringify({ email: 'unknown-4@sjsu.edu', redirectTo: '/dashboard/sign-in?reset=1' }),
      })
    );
    assert.equal(diffIpReset.status, 200);

    // -----------------------------------------------------------------------
    // 4. Password reset: hashed identifiers, 15m expiry, fragment->POST, single-use, concurrent, rollback
    // -----------------------------------------------------------------------
    // Link Google account to a credential user: verify same-email succeeds, mismatched fails
    const initialPwHash = await hashPassword('Initial-Strong-Password-1!');
    await changeEditorAccess('admin@sjsu.edu', 'reset-user@sjsu.edu', 'invite');
    await owner.query(
      `insert into public.rcc_auth_user (id, name, email, "emailVerified", "createdAt", "updatedAt")
       values ('reset-user-id', 'Reset User', 'reset-user@sjsu.edu', true, now(), now())`
    );
    await owner.query(
      `insert into public.rcc_auth_account (id, "accountId", "providerId", "userId", password, "createdAt", "updatedAt")
       values ('reset-cred-id', 'reset-user-id', 'credential', 'reset-user-id', $1, now(), now())`,
      [initialPwHash]
    );

    // Sign in with initial password to create an active session
    const pwSignIn = await callAuth(
      new Request(`${APP_ORIGIN}/api/auth/sign-in/email`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: APP_ORIGIN, 'x-real-ip': '198.51.100.50' },
        body: JSON.stringify({ email: 'reset-user@sjsu.edu', password: 'Initial-Strong-Password-1!' }),
      })
    );
    assert.equal(pwSignIn.status, 200);
    const resetUserSessionCookie = pwSignIn.headers
      .getSetCookie()
      .map((c) => c.split(';')[0])
      .join('; ');

    // Linking different Google email to reset-user must fail
    const mismatchLinkCb = await runGoogleOAuthFlow(
      { email: 'editor1@sjsu.edu', email_verified: true, hd: 'sjsu.edu', sub: 'sub-mismatch' },
      { linkCookie: resetUserSessionCookie }
    );
    assert.ok(mismatchLinkCb.headers.get('location')?.includes('error='), 'mismatched Google link must fail');

    // Linking matching Google email to reset-user must succeed
    const matchLinkCb = await runGoogleOAuthFlow(
      { email: 'reset-user@sjsu.edu', email_verified: true, hd: 'sjsu.edu', sub: 'sub-reset-user' },
      { linkCookie: resetUserSessionCookie }
    );
    assert.equal(matchLinkCb.headers.get('location'), '/dashboard');

    // Request password reset
    const emailsBeforeReset = sentEmails.length;
    const reqReset = await callAuth(
      new Request(`${APP_ORIGIN}/api/auth/request-password-reset`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: APP_ORIGIN, 'x-real-ip': '198.51.100.51' },
        body: JSON.stringify({ email: 'reset-user@sjsu.edu', redirectTo: '/dashboard/sign-in?reset=1' }),
      })
    );
    assert.equal(reqReset.status, 200);
    assert.equal(sentEmails.length, emailsBeforeReset + 1);

    const resetEmail = sentEmails.at(-1)!;
    const urlLine = resetEmail.text.match(/https?:\/\/\S+/)?.[0];
    assert.ok(urlLine, 'reset email must contain URL');
    const resetUrl = new URL(urlLine);
    assert.equal(resetUrl.pathname, '/dashboard/sign-in');
    assert.equal(resetUrl.searchParams.get('reset'), '1');
    assert.equal(resetUrl.searchParams.get('token'), null, 'token must NOT be in query string');
    const rawToken = new URLSearchParams(resetUrl.hash.slice(1)).get('token');
    assert.ok(rawToken && rawToken.length >= 16, 'raw token must be in fragment');

    // Check DB storage: hashed identifier, ~15m expiry, no raw token in DB
    const expectedHash = base64UrlSha256(`reset-password:${rawToken}`);
    const verRows = await owner.query(
      `select identifier, value, extract(epoch from ("expiresAt" - "createdAt")) as ttl
       from public.rcc_auth_verification where value = 'reset-user-id'`
    );
    assert.equal(verRows.rows.length, 1);
    assert.equal(verRows.rows[0].identifier, expectedHash, 'reset identifier must be stored as SHA-256 hash');
    assert.ok(!verRows.rows[0].identifier.includes(rawToken), 'raw token must not appear in verification table');
    assert.ok(
      verRows.rows[0].ttl >= 895 && verRows.rows[0].ttl <= 905,
      `expected ~900s TTL, got ${verRows.rows[0].ttl}`
    );

    // Legacy GET /api/auth/reset-password/:token denied with no-store & no-referrer
    const legacyGetRoute = await callAuth(
      new Request(`${APP_ORIGIN}/api/auth/reset-password/${rawToken}?callbackURL=/dashboard/sign-in`, {
        method: 'GET',
      })
    );
    assert.equal(legacyGetRoute.status, 303);
    assert.equal(legacyGetRoute.headers.get('location'), '/dashboard/sign-in?error=INVALID_TOKEN');
    assert.equal(legacyGetRoute.headers.get('cache-control'), 'no-store');
    assert.equal(legacyGetRoute.headers.get('referrer-policy'), 'no-referrer');

    const directHandlerLegacyGet = await getOfficerAuth().handler(
      new Request(`${APP_ORIGIN}/api/auth/reset-password/${rawToken}?callbackURL=/dashboard/sign-in`, { method: 'GET' })
    );
    assert.equal(directHandlerLegacyGet.status, 400);

    // Rate-limit table must never store /reset-password/<token> paths
    const rlResetRows = await owner.query(
      `select key from public.rcc_auth_rate_limit where key like '%/reset-password/%'`
    );
    assert.equal(rlResetRows.rows.length, 0);

    // Query-string token on POST /api/auth/reset-password must be rejected without consuming token
    const queryTokenPost = await callAuth(
      new Request(`${APP_ORIGIN}/api/auth/reset-password?token=${rawToken}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: APP_ORIGIN, 'x-real-ip': '198.51.100.52' },
        body: JSON.stringify({ newPassword: 'Should-Fail-Query-1!' }),
      })
    );
    assert.equal(queryTokenPost.status, 400);

    // Malformed & short-password attempts must fail without consuming token
    const malformedPost = await callAuth(
      new Request(`${APP_ORIGIN}/api/auth/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: APP_ORIGIN, 'x-real-ip': '198.51.100.52' },
        body: JSON.stringify({ token: 'malformed-token-value', newPassword: 'Valid-Password-123!' }),
      })
    );
    assert.equal(malformedPost.status, 400);

    const shortPwPost = await callAuth(
      new Request(`${APP_ORIGIN}/api/auth/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: APP_ORIGIN, 'x-real-ip': '198.51.100.53' },
        body: JSON.stringify({ token: rawToken, newPassword: 'short' }),
      })
    );
    assert.equal(shortPwPost.status, 400);

    // Transaction rollback test: inject DB failure during rcc_auth_account update inside reset transaction
    await owner.query(`
      create or replace function public.test_abort_reset_update() returns trigger language plpgsql as $$
      begin
        raise exception 'simulated transaction failure';
      end;
      $$;
      create trigger trg_test_abort_reset
        before update on public.rcc_auth_account
        for each row execute function public.test_abort_reset_update();
    `);
    const abortedReset = await callAuth(
      new Request(`${APP_ORIGIN}/api/auth/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: APP_ORIGIN, 'x-real-ip': '198.51.100.54' },
        body: JSON.stringify({ token: rawToken, newPassword: 'Rolled-Back-Password-1!' }),
      })
    );
    assert.ok(abortedReset.status >= 400, 'simulated DB failure must fail request');
    await owner.query(
      `drop trigger trg_test_abort_reset on public.rcc_auth_account; drop function public.test_abort_reset_update();`
    );

    // Verify rollback preserved verification row, session, and original password
    const postRollbackVer = await owner.query(
      `select count(*)::int as c from public.rcc_auth_verification where value = 'reset-user-id'`
    );
    assert.equal(postRollbackVer.rows[0].c, 1, 'rollback must preserve verification token');
    const postRollbackSession = await callAuth(
      new Request(`${APP_ORIGIN}/api/auth/get-session`, { headers: { Cookie: resetUserSessionCookie } })
    );
    const postRollbackSessionData = await postRollbackSession.json();
    assert.ok(postRollbackSessionData?.user?.id === 'reset-user-id', 'rollback must preserve existing session');

    // Concurrent redemption race with the SAME token: exactly 1 succeeds, others fail
    const concurrentPasswords = Array.from({ length: 6 }, (_, i) => `Concurrent-Win-Pass-${i}-123!`);
    const raceResults = await Promise.all(
      concurrentPasswords.map((pw, idx) =>
        callAuth(
          new Request(`${APP_ORIGIN}/api/auth/reset-password`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Origin: APP_ORIGIN, 'x-real-ip': `198.51.100.${60 + idx}` },
            body: JSON.stringify({ token: rawToken, newPassword: pw }),
          })
        )
      )
    );
    const winners = raceResults
      .map((r, i) => ({ status: r.status, pw: concurrentPasswords[i] }))
      .filter((x) => x.status === 200);
    const losers = raceResults.filter((r) => r.status !== 200);
    assert.equal(winners.length, 1, 'exactly 1 concurrent reset request must succeed');
    assert.equal(losers.length, 5, 'remaining concurrent reset requests must fail');

    // Existing session was revoked by successful reset
    const postResetSession = await callAuth(
      new Request(`${APP_ORIGIN}/api/auth/get-session`, { headers: { Cookie: resetUserSessionCookie } })
    );
    assert.equal(await postResetSession.json(), null, 'existing session must be revoked on password reset');

    // Reused token rejected
    const reusedReset = await callAuth(
      new Request(`${APP_ORIGIN}/api/auth/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: APP_ORIGIN, 'x-real-ip': '198.51.100.70' },
        body: JSON.stringify({ token: rawToken, newPassword: 'Reuse-Should-Fail-123!' }),
      })
    );
    assert.equal(reusedReset.status, 400, 'reused token must be rejected');

    // Winning password works for sign-in
    const newPwSignIn = await callAuth(
      new Request(`${APP_ORIGIN}/api/auth/sign-in/email`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: APP_ORIGIN, 'x-real-ip': '198.51.100.71' },
        body: JSON.stringify({ email: 'reset-user@sjsu.edu', password: winners[0].pw }),
      })
    );
    assert.equal(newPwSignIn.status, 200, 'winning password from reset must sign in');

    // Expired token rejected
    await owner.query(
      `update public.rcc_auth_email_cooldown set available_at = now() - interval '1 second' where recipient = $1`,
      [hmacCooldownKey('reset-user@sjsu.edu', TEST_SECRET)]
    );
    const reqExpired = await callAuth(
      new Request(`${APP_ORIGIN}/api/auth/request-password-reset`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: APP_ORIGIN, 'x-real-ip': '198.51.100.72' },
        body: JSON.stringify({ email: 'reset-user@sjsu.edu', redirectTo: '/dashboard/sign-in?reset=1' }),
      })
    );
    assert.equal(reqExpired.status, 200);
    const expiredUrl = new URL(sentEmails.at(-1)!.text.match(/https?:\/\/\S+/)![0]);
    const expiredToken = new URLSearchParams(expiredUrl.hash.slice(1)).get('token')!;
    await owner.query(
      `update public.rcc_auth_verification set "expiresAt" = now() - interval '1 second' where identifier = $1`,
      [base64UrlSha256(`reset-password:${expiredToken}`)]
    );
    const expiredAttempt = await callAuth(
      new Request(`${APP_ORIGIN}/api/auth/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: APP_ORIGIN, 'x-real-ip': '198.51.100.73' },
        body: JSON.stringify({ token: expiredToken, newPassword: 'Expired-Should-Fail-123!' }),
      })
    );
    assert.equal(expiredAttempt.status, 400, 'expired reset token must be rejected');

    console.log('ALL PHASE 1 OFFICER SECURITY VERIFICATIONS PASSED.');
  } finally {
    globalThis.fetch = originalFetch;
    const globalDb = (globalThis as { rccOfficerDatabase?: { $client?: { end(): Promise<void> } } }).rccOfficerDatabase;
    await globalDb?.$client?.end().catch(() => {});
    await runtime.end().catch(() => {});
    await owner.end().catch(() => {});
    await pgInstance.stop().catch(() => {});
    await rm(dbDir, { recursive: true, force: true }).catch(() => {});
  }
}

await main();
