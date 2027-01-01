import type { emailDeliveryMode } from './auth-mail';

/** Where Better Auth's handler is mounted (src/app/api/auth/[...all]/route.ts). */
export const OFFICER_AUTH_BASE_PATH = '/api/auth';

/**
 * Every Better Auth endpoint the officer UI reaches over HTTP, by method.
 * Anything else under /api/auth is answered with 404 before Better Auth sees
 * it. Server code calls `getOfficerAuth().api.*` directly (getSession,
 * setPassword, revokeOtherSessions, magicLinkVerify), which does not go
 * through this route and is guarded by the app's own actions instead.
 */
export const OFFICER_AUTH_ENDPOINTS: Readonly<Record<string, readonly ('GET' | 'POST')[]>> = {
  // officerAuthClient.useSession (header OfficerMenu)
  '/get-session': ['GET'],
  // SignOutButton, AccountMenu, OfficerMenu, ReauthAlert
  '/sign-out': ['POST'],
  // SignInForm
  '/sign-in/email': ['POST'],
  '/sign-in/social': ['POST'],
  '/sign-in/magic-link': ['POST'],
  '/request-password-reset': ['POST'],
  '/reset-password': ['POST'],
  // ResetPasswordDialog (requires the current password)
  '/change-password': ['POST'],
  // ConnectGoogle (also requires a fresh session, see auth.ts)
  '/link-social': ['POST'],
  // Google redirects back here for sign-in and linking (response_mode=query)
  '/callback/google': ['GET'],
  // Links in verification emails (sent when an unverified account signs in)
  '/verify-email': ['GET'],
};

/**
 * Core and plugin endpoints the officer UI never calls over HTTP. Also passed
 * to Better Auth as `disabledPaths`, so they stay off even if the handler is
 * mounted without the route allowlist.
 */
export const OFFICER_AUTH_DISABLED_PATHS = [
  '/sign-up/email',
  '/update-user',
  '/update-session',
  '/change-email',
  '/set-password',
  '/delete-user',
  '/delete-user/callback',
  '/verify-password',
  '/list-sessions',
  '/revoke-session',
  '/revoke-sessions',
  '/revoke-other-sessions',
  '/list-accounts',
  '/unlink-account',
  '/get-access-token',
  '/refresh-token',
  '/account-info',
  '/send-verification-email',
  '/magic-link/verify',
  '/ok',
  '/error',
];

/** The Better Auth path (without the mount prefix) for a request URL, or null outside the mount. */
export function officerAuthPath(url: string): string | null {
  let pathname: string;
  try {
    pathname = new URL(url).pathname;
  } catch {
    return null;
  }
  if (!pathname.startsWith(`${OFFICER_AUTH_BASE_PATH}/`)) return null;
  return pathname.slice(OFFICER_AUTH_BASE_PATH.length);
}

/**
 * Exact, case-sensitive match on the raw (still percent-encoded) path, so no
 * encoding, trailing slash or duplicate slash reaches a different endpoint
 * than the one allowlisted.
 */
export function isAllowedOfficerAuthRequest(method: string, url: string): boolean {
  const path = officerAuthPath(url);
  if (!path || !Object.hasOwn(OFFICER_AUTH_ENDPOINTS, path)) return false;
  return (OFFICER_AUTH_ENDPOINTS[path] as readonly string[]).includes(method.toUpperCase());
}

/** Endpoints whose only purpose is to send an email. */
const EMAIL_SENDING_PATHS = new Set(['/sign-in/magic-link', '/request-password-reset', '/send-verification-email']);

export const EMAIL_NOT_CONFIGURED = {
  code: 'EMAIL_NOT_CONFIGURED',
  message: 'Email sign-in is not configured. Sign in with Google or ask an RCC admin.',
} as const;

/**
 * True when a request would only send an email and email delivery is off.
 * Such requests are refused (503) instead of reporting a send that never
 * happens. Requests for uninvited addresses still get the normal response
 * when delivery is on, so invitations can't be probed.
 */
export function refusesEmailRequest(path: string | undefined, mode: ReturnType<typeof emailDeliveryMode>): boolean {
  return mode === 'off' && path !== undefined && EMAIL_SENDING_PATHS.has(path);
}

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * Validates the Better Auth settings. In production the secret must be at
 * least 32 characters and the base URL must be HTTPS (HTTP is allowed only
 * for a loopback host, e.g. `next start` on a laptop).
 */
/** A missing or invalid auth setting. Its messages are fixed text, safe to log. */
export class OfficerAuthConfigurationError extends Error {}

export function officerAuthConfig(env: Record<string, string | undefined>): { baseURL: string; secret: string } {
  const baseURL = env.BETTER_AUTH_URL?.trim();
  const secret = env.BETTER_AUTH_SECRET;
  if (!baseURL || !secret)
    throw new OfficerAuthConfigurationError('BETTER_AUTH_URL and BETTER_AUTH_SECRET are required.');

  let url: URL;
  try {
    url = new URL(baseURL);
  } catch {
    throw new OfficerAuthConfigurationError('BETTER_AUTH_URL must be an absolute URL.');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:')
    throw new OfficerAuthConfigurationError('BETTER_AUTH_URL must be an HTTP(S) URL.');

  if (env.NODE_ENV === 'production') {
    if (secret.length < 32)
      throw new OfficerAuthConfigurationError('BETTER_AUTH_SECRET must be at least 32 characters in production.');
    if (url.protocol !== 'https:' && !LOOPBACK_HOSTS.has(url.hostname)) {
      throw new OfficerAuthConfigurationError('BETTER_AUTH_URL must use https in production.');
    }
  }
  return { baseURL, secret };
}
