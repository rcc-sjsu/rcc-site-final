import { z } from 'zod';
import { readFile } from 'node:fs/promises';
import pg from 'pg';
import { detectAlreadyApplied } from './officer-migration-checks.mjs';

const orderedMigrations = [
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
];

const modes = {
  initial: orderedMigrations,
  harden: orderedMigrations.slice(2),
  roles: orderedMigrations.slice(3),
  delete: orderedMigrations.slice(4),
  images: orderedMigrations.slice(5),
  students: orderedMigrations.slice(6),
  ambassadors: orderedMigrations.slice(8),
};

async function loadLocalEnvValue(name) {
  if (process.env[name]) return process.env[name];
  try {
    const content = await readFile(new URL('../.env.officers-migration.local', import.meta.url), 'utf8');
    for (const rawLine of content.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const eq = line.indexOf('=');
      if (eq === -1) continue;
      const key = line.slice(0, eq).trim();
      if (key !== name) continue;
      let value = line.slice(eq + 1).trim();
      if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
        value = value.slice(1, -1);
      }
      return value || undefined;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

const rawArg = process.argv[2];
const isAutoMode = !rawArg || rawArg === 'auto' || rawArg === 'migrate';
const explicitMigrations = !isAutoMode && Object.hasOwn(modes, rawArg) ? modes[rawArg] : undefined;

if (!isAutoMode && !explicitMigrations) {
  console.error(
    'Usage: bun run db:migrate [initial|harden|roles|delete|images|students|ambassadors] (reads RCC_MIGRATION_DATABASE_URL from env or .env.officers-migration.local).'
  );
  process.exit(1);
}

const LOCAL_DB_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

function isLocalDatabase(uri) {
  return LOCAL_DB_HOSTS.has(uri.hostname);
}

/**
 * Remote databases must use verified TLS: sslmode=verify-full plus a CA file
 * (sslrootcert). The TLS options are set explicitly rather than trusting the
 * URI parser, so certificate and hostname checks can't be silently skipped.
 */
async function migrationConnectionConfig(raw) {
  let uri;
  try {
    uri = new URL(raw);
  } catch {
    console.error('RCC_MIGRATION_DATABASE_URL is not a valid URL.');
    process.exit(1);
  }
  if (isLocalDatabase(uri)) return { connectionString: raw };

  const sslmode = uri.searchParams.get('sslmode');
  const rootCertPath = uri.searchParams.get('sslrootcert');
  if (sslmode !== 'verify-full' || !rootCertPath || uri.searchParams.has('uselibpqcompat')) {
    console.error('RCC_MIGRATION_DATABASE_URL must set sslmode=verify-full and sslrootcert for remote databases.');
    process.exit(1);
  }
  let ca;
  try {
    ca = await readFile(rootCertPath, 'utf8');
  } catch {
    console.error('Could not read the CA certificate named by sslrootcert.');
    process.exit(1);
  }
  for (const key of ['sslmode', 'sslrootcert', 'sslcert', 'sslkey', 'ssl']) uri.searchParams.delete(key);
  return {
    connectionString: uri.toString(),
    ssl: { ca, rejectUnauthorized: true, servername: uri.hostname },
  };
}

/**
 * Refuse to run migrations unless the client socket is TLS with a verified
 * certificate. (Supabase's pooler terminates TLS, so pg_stat_ssl on the server
 * side can't be used for this check.)
 */
async function assertEncryptedSession(db, raw) {
  if (isLocalDatabase(new URL(raw))) return;
  const socket = db.connection?.stream;
  if (!socket?.encrypted || socket.authorized !== true) {
    await db.end().catch(() => {});
    console.error('Refusing to migrate: the database connection is not using verified TLS.');
    process.exit(1);
  }
}

const connectionString = await loadLocalEnvValue('RCC_MIGRATION_DATABASE_URL');
const admin = (await loadLocalEnvValue('RCC_FIRST_ADMIN_EMAIL'))?.trim().toLowerCase();
// The first admin enrolls through the emailed setup link, so it must pass the
// same Zod email schema as the invitation form and Better Auth's endpoints.
const allowedAdmin =
  (admin?.length ?? 0) <= 254 &&
  /^[^@\s\x00-\x1f\x7f]+@[^@\s\x00-\x1f\x7f]+\.[^@\s\x00-\x1f\x7f.]+$/.test(admin ?? '') &&
  z.email().safeParse(admin).success;

if (!connectionString || (rawArg === 'initial' && !allowedAdmin)) {
  console.error('Missing RCC_MIGRATION_DATABASE_URL (set it in env or .env.officers-migration.local).');
  if (rawArg === 'initial') console.error('Initial installation also requires a valid RCC_FIRST_ADMIN_EMAIL.');
  process.exit(1);
}

const client = new pg.Client({
  ...(await migrationConnectionConfig(connectionString)),
  connectionTimeoutMillis: 10_000,
});
async function applyMigration(migration) {
  const source = new URL(`../supabase/migrations/${migration}`, import.meta.url);
  await client.query(await readFile(source, 'utf8'));
}

try {
  await client.connect();
  await assertEncryptedSession(client, connectionString);
  await client.query('begin');
  await client.query('select pg_advisory_xact_lock(807635924124)');

  if (isAutoMode) {
    await client.query(`
      create table if not exists public._rcc_migrations (
        name text primary key,
        applied_at timestamptz not null default now()
      );
    `);
    await client.query(`alter table public._rcc_migrations enable row level security;`);
    await client.query(`revoke all on public._rcc_migrations from public, anon, authenticated, service_role;`);
    await client.query(`
      do $$
      begin
        if exists (select 1 from pg_roles where rolname = 'rcc_officer_runtime') then
          revoke all on public._rcc_migrations from rcc_officer_runtime;
        end if;
      end
      $$;
    `);

    const applied = [];
    let seedFirstAdmin = false;
    for (const migration of orderedMigrations) {
      // Check the current schema even for recorded migrations: older runners
      // could record existing legacy tables without the required hardening.
      if (!(await detectAlreadyApplied(client, migration))) {
        if (migration === '04_officer_content.sql') {
          const { rows } = await client.query(`select to_regclass('public.rcc_editors') is null as fresh`);
          if (rows[0]?.fresh && !allowedAdmin) {
            throw Object.assign(new Error('Initial installation requires a valid RCC_FIRST_ADMIN_EMAIL.'), {
              code: 'MISSING_FIRST_ADMIN',
            });
          }
          await applyMigration(migration);
          // Seeded after every migration: the role column arrives in 07, and
          // 05's legacy domain rule (replaced by 15) would reject other domains.
          seedFirstAdmin = Boolean(rows[0]?.fresh);
        } else {
          await applyMigration(migration);
        }
        applied.push(migration);
      }
      await client.query(`insert into public._rcc_migrations (name) values ($1) on conflict do nothing`, [migration]);
    }
    if (seedFirstAdmin) {
      await client.query(
        `insert into public.rcc_editors (email, role) values ($1, $2) on conflict (email) do update set role = excluded.role`,
        [admin, 'admin']
      );
    }

    await client.query('commit');
    console.log(applied.length ? `Applied migrations: ${applied.join(', ')}` : 'Database is already up to date.');
  } else {
    for (const migration of explicitMigrations) {
      await applyMigration(migration);
    }
    if (rawArg === 'initial') {
      await client.query(
        'insert into public.rcc_editors (email, role) values ($1, $2) on conflict (email) do update set role = excluded.role',
        [admin, 'admin']
      );
    }
    await client.query('commit');
    console.log('Officer database migrations applied.');
  }
} catch (error) {
  await client.query('rollback').catch(() => {});
  console.error(`Officer migration failed (${error.code ?? 'database error'}).`);
  process.exitCode = 1;
} finally {
  await client.end();
}
