import { readFileSync } from 'node:fs';
import { isIP } from 'node:net';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool, type PoolConfig } from 'pg';
import { isOfficerEmail, normalizeOfficerEmail, OFFICER_ROLES } from './email';
import { editors } from './schema';
import { isSupabaseDatabaseHost, SUPABASE_ROOT_2021_CA } from './supabase-ca';

export class OfficerDatabaseConfigurationError extends Error {}

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

/**
 * Query parameters that change TLS in `pg`. pg-connection-string reads each
 * key once (the last value wins), and several keys interact (`ssl=false`
 * plus `sslmode` still enables TLS, `uselibpqcompat` changes what `sslmode`
 * means), so the validator and the driver must never have to interpret them
 * differently. Remote URIs may carry only `sslmode=verify-full` and an
 * optional `sslrootcert`; the TLS options are then passed to pg explicitly.
 */
const TLS_PARAMS = [
  'sslmode',
  'ssl',
  'sslcert',
  'sslkey',
  'sslrootcert',
  'sslpassword',
  'sslcrl',
  'sslnegotiation',
  'uselibpqcompat',
] as const;
const REMOTE_ALLOWED_TLS_PARAMS = new Set(['sslmode', 'sslrootcert']);
// `host`/`hostaddr` would send pg somewhere other than the validated hostname;
// `user`/`options` would change the role or its settings.
const FORBIDDEN_PARAMS = ['user', 'options', 'host', 'hostaddr'];

function parseOfficerDatabaseUrl(connectionString: string) {
  let uri: URL;
  try {
    uri = new URL(connectionString);
  } catch {
    throw new OfficerDatabaseConfigurationError(
      'RCC_DATABASE_URL must be a PostgreSQL URI for the officer runtime role.'
    );
  }
  if (
    !['postgres:', 'postgresql:'].includes(uri.protocol) ||
    FORBIDDEN_PARAMS.some((key) => uri.searchParams.has(key)) ||
    !/^rcc_officer_runtime(?:\.[a-z0-9]+)?$/.test(uri.username)
  ) {
    throw new OfficerDatabaseConfigurationError('RCC_DATABASE_URL must use the rcc_officer_runtime role.');
  }

  const keys = [...uri.searchParams.keys()];
  if (new Set(keys).size !== keys.length) {
    throw new OfficerDatabaseConfigurationError('RCC_DATABASE_URL must not repeat query parameters.');
  }

  const tlsKeys = keys.filter((key) => (TLS_PARAMS as readonly string[]).includes(key));
  // pg ignores `ssl` as soon as any other TLS key is present: never accept both.
  if (uri.searchParams.has('ssl') && tlsKeys.length > 1) {
    throw new OfficerDatabaseConfigurationError('RCC_DATABASE_URL has conflicting TLS parameters.');
  }

  const isLoopback = LOOPBACK_HOSTS.has(uri.hostname.toLowerCase());
  if (!isLoopback) {
    if (
      uri.searchParams.get('sslmode') !== 'verify-full' ||
      tlsKeys.some((key) => !REMOTE_ALLOWED_TLS_PARAMS.has(key)) ||
      uri.searchParams.get('sslrootcert') === ''
    ) {
      throw new OfficerDatabaseConfigurationError(
        'RCC_DATABASE_URL must enforce sslmode=verify-full for remote databases (only sslrootcert may be added).'
      );
    }
  }
  return { uri, isLoopback };
}

export function validateOfficerDatabaseUrl(connectionString: string) {
  parseOfficerDatabaseUrl(connectionString);
}

/**
 * The pg pool settings for a validated runtime URI. Loopback URIs pass through
 * unchanged (no TLS needed locally). Remote URIs lose their TLS query
 * parameters, which pg would otherwise parse and let override these options,
 * and get verified TLS explicitly: certificate chain, hostname (SNI), and the
 * CA: from sslrootcert, else RCC_DATABASE_CA_CERT, else the built-in Supabase
 * root for Supabase hosts.
 */
export function officerPoolConfig(
  connectionString: string,
  readCertificate: (path: string) => string = (path) => readFileSync(path, 'utf8'),
  inlineCertificate: string | undefined = process.env.RCC_DATABASE_CA_CERT
): Pick<PoolConfig, 'connectionString' | 'ssl'> {
  const { uri, isLoopback } = parseOfficerDatabaseUrl(connectionString);
  if (isLoopback) return { connectionString };

  const rootCertPath = uri.searchParams.get('sslrootcert');
  let ca: string | undefined;
  // Hosts without a filesystem for certificates (Vercel) pass the CA's PEM in
  // RCC_DATABASE_CA_CERT instead; literal "\n" sequences are accepted too.
  const inline = inlineCertificate?.trim().replace(/\\n/g, '\n');
  if (!rootCertPath && inline) {
    if (!inline.includes('-----BEGIN CERTIFICATE-----')) {
      throw new OfficerDatabaseConfigurationError('RCC_DATABASE_CA_CERT must be a PEM certificate.');
    }
    ca = inline;
  }
  if (rootCertPath) {
    try {
      ca = readCertificate(rootCertPath);
    } catch {
      throw new OfficerDatabaseConfigurationError('Could not read the CA certificate named by sslrootcert.');
    }
  }
  for (const key of TLS_PARAMS) uri.searchParams.delete(key);

  const hostname = uri.hostname.replace(/^\[(.+)\]$/, '$1');
  // Supabase hosts need no configured CA: its public root is built in.
  if (!ca && isSupabaseDatabaseHost(hostname)) ca = SUPABASE_ROOT_2021_CA;
  return {
    connectionString: uri.toString(),
    ssl: {
      rejectUnauthorized: true,
      ...(ca ? { ca } : {}),
      // SNI and hostname checks need a DNS name; IP literals are checked against the certificate's IP SANs.
      ...(isIP(hostname) ? {} : { servername: hostname }),
    },
  };
}

function connect(connectionString: string) {
  const pool = new Pool({ ...officerPoolConfig(connectionString), max: 3, connectionTimeoutMillis: 5000 });
  pool.on('error', () => console.error('Officer database connection error.'));
  return drizzle(pool);
}

const globalDatabase = globalThis as typeof globalThis & { rccOfficerDatabase?: ReturnType<typeof connect> };

export function officerDatabase() {
  const connectionString = process.env.RCC_DATABASE_URL;
  if (!connectionString) throw new OfficerDatabaseConfigurationError('RCC_DATABASE_URL is required.');
  return (globalDatabase.rccOfficerDatabase ??= connect(connectionString));
}

export async function editorRole(email: string) {
  if (!isOfficerEmail(email)) return undefined;

  const [editor] = await officerDatabase()
    .select({ role: editors.role })
    .from(editors)
    .where(eq(editors.email, normalizeOfficerEmail(email)));
  // Fail closed on a role this code doesn't know (e.g. 'visitor' on a database that hasn't run migration 18).
  return editor && (OFFICER_ROLES as readonly string[]).includes(editor.role) ? editor.role : undefined;
}
