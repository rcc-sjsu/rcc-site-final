import { isIP } from 'node:net';

/**
 * The request header Better Auth reads the client IP from, for rate limits.
 *
 * Without one, Better Auth puts every client in one shared bucket, so a
 * single client can exhaust sign-in and reset limits for everyone. Vercel's
 * edge overwrites `x-real-ip` with the connecting client's address, so it is
 * safe to trust there. Elsewhere only an explicitly configured header is used.
 */
export function resolveTrustedIpHeader(env: Record<string, string | undefined>): {
  header: string | undefined;
  warning?: string;
} {
  const configured = env.RCC_AUTH_TRUSTED_IP_HEADER?.trim().toLowerCase();
  if (configured) {
    return /^[a-z0-9-]+$/.test(configured)
      ? { header: configured }
      : { header: undefined, warning: 'RCC_AUTH_TRUSTED_IP_HEADER is not a valid header name; ignoring it.' };
  }
  if (env.VERCEL) return { header: 'x-real-ip' };
  if (env.NODE_ENV === 'production') {
    return {
      header: undefined,
      warning:
        'RCC_AUTH_TRUSTED_IP_HEADER is not set: officer auth rate limits share one bucket for all clients. Set it to a header your ingress overwrites.',
    };
  }
  return { header: undefined };
}

export function trustedClientIp(headers: Headers, env: Record<string, string | undefined> = process.env) {
  const { header } = resolveTrustedIpHeader(env);
  const value = header ? headers.get(header)?.trim() : undefined;
  if (!value) return undefined;
  const version = isIP(value);
  if (version === 4) return value;
  // Normalize alternate IPv6 spellings into the same bucket.
  if (version === 6 && !value.includes('%')) return new URL(`http://[${value}]`).hostname.slice(1, -1);
  return undefined;
}
