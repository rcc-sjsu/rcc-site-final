import { dashboardOrigin, dashboardPath } from './dashboard-url';
import { betterAuth } from 'better-auth/minimal';
import { APIError, createAuthMiddleware, getSessionFromCtx } from 'better-auth/api';
import { magicLink } from 'better-auth/plugins';
import { verifyGoogleIdToken } from 'better-auth/social-providers';
import { drizzleAdapter } from '@better-auth/drizzle-adapter';
import { createHash } from 'node:crypto';
import { and, eq, isNotNull, like, ne, sql } from 'drizzle-orm';
import { emailDeliveryMode, queueOfficerAuthEmail } from './auth-mail';
import {
  EMAIL_NOT_CONFIGURED,
  OFFICER_AUTH_DISABLED_PATHS,
  officerAuthConfig,
  refusesEmailRequest,
} from './auth-policy';
import { resolveTrustedIpHeader } from './client-ip';
import { editorRole, officerDatabase } from './db';
import { isOfficerEmail, normalizeOfficerEmail } from './email';
import { isSessionFresh, SENSITIVE_ACTION_MAX_SESSION_AGE_SECONDS } from './form-actions';
import { isGoogleAuthoritativeEmail, verifiedGoogleOfficerEmail } from './google-identity';
import { accounts, authSchema, editors, users, verifications } from './schema';

/** Setup links an officer asks for themselves (sign-in page, “First time?”). */
export const SETUP_LINK_TTL_SECONDS = 15 * 60;
/** Invitation links an admin sends (new invite or Resend invite). */
export const INVITE_LINK_TTL_SECONDS = 7 * 24 * 60 * 60;

/** How the magic-link plugin stores a token (storeToken: 'hashed'): SHA-256, base64url, no padding. */
function storedMagicLinkIdentifier(token: string) {
  return `magic-link:${createHash('sha256').update(token).digest('base64url')}`;
}

/**
 * Gives a just-created invitation link the invitation lifetime and retires
 * every other outstanding setup link for the address, so only the newest
 * invitation works. Returns the link's expiry.
 */
async function extendInvitationLink(email: string, token: string) {
  const identifier = storedMagicLinkIdentifier(token);
  const emailFragment = JSON.stringify({ email: email.toLowerCase() }).slice(1, -1);
  return officerDatabase().transaction(async (tx) => {
    await tx
      .delete(verifications)
      .where(
        and(
          like(verifications.identifier, 'magic-link:%'),
          ne(verifications.identifier, identifier),
          sql`strpos(lower(${verifications.value}), ${emailFragment}) > 0`
        )
      );
    const [row] = await tx
      .update(verifications)
      .set({ expiresAt: sql`statement_timestamp() + make_interval(secs => ${INVITE_LINK_TTL_SECONDS})` })
      .where(eq(verifications.identifier, identifier))
      .returning({ expiresAt: verifications.expiresAt });
    return row?.expiresAt;
  });
}

export const SESSION_NOT_FRESH_MESSAGE =
  'For your security, sign out and sign in again before connecting another sign-in method.';

const identityRejected = {
  error: 'officer_identity_not_allowed',
  errorDescription: 'Sign in with your invited RCC officer account.',
};

function safeHttpsOrigin(raw: string | undefined) {
  try {
    const url = raw ? new URL(raw) : null;
    return url?.protocol === 'https:' ? url.origin : undefined;
  } catch {
    return undefined;
  }
}

function createOfficerAuth() {
  // Better Auth runs on the dashboard's host: BETTER_AUTH_URL defaults to it (NEXT_PUBLIC_RCC_DASHBOARD_URL)
  const { baseURL, secret } = officerAuthConfig({
    ...process.env,
    BETTER_AUTH_URL: process.env.BETTER_AUTH_URL || dashboardOrigin || undefined,
  });
  if (dashboardOrigin && new URL(baseURL).origin !== dashboardOrigin)
    console.warn('BETTER_AUTH_URL differs from the dashboard URL: sign-in only works on the dashboard host.');
  // Public origin for email images and links to the sign-in page. Defaults to
  // the app URL; set it when testing from localhost so images load in inboxes.
  const emailSiteUrl = safeHttpsOrigin(process.env.RCC_EMAIL_SITE_URL) ?? baseURL;

  const clientId = process.env.RCC_GOOGLE_CLIENT_ID;
  const clientSecret = process.env.RCC_GOOGLE_CLIENT_SECRET;
  const { header: trustedIpHeader, warning: ipWarning } = resolveTrustedIpHeader(process.env);
  if (ipWarning) console.warn(ipWarning);
  if (process.env.NODE_ENV === 'production' && emailDeliveryMode() === 'off') {
    console.warn(
      'RESEND_API_KEY and RCC_AUTH_EMAIL_FROM are not set: officer setup, reset and verification emails are disabled.'
    );
  }

  return betterAuth({
    appName: 'RCC Officers',
    baseURL,
    secret,
    // Defense in depth: the route handler already allowlists endpoints.
    disabledPaths: OFFICER_AUTH_DISABLED_PATHS,
    database: drizzleAdapter(officerDatabase(), { provider: 'pg', schema: authSchema, transaction: true }),
    advanced: {
      ipAddress: {
        // Use only an IP header that trusted ingress overwrites (configured,
        // or x-real-ip on Vercel). Without one, Better Auth falls back to a
        // shared endpoint bucket.
        ipAddressHeaders: trustedIpHeader ? [trustedIpHeader] : [],
      },
    },
    account: {
      accountLinking: { enabled: true, disableImplicitLinking: true, allowDifferentEmails: false },
      encryptOAuthTokens: true,
    },
    session: {
      // One recent-sign-in rule for Better Auth's fresh-session checks and the
      // app's own sensitive actions (isSessionFresh).
      freshAge: SENSITIVE_ACTION_MAX_SESSION_AGE_SECONDS,
    },
    user: {
      changeEmail: { enabled: false },
      deleteUser: { enabled: false },
      validateUserInfo: async ({ user, source }, context) => {
        if (source.method === 'oauth') {
          if (source.oauth?.providerId !== 'google') return identityRejected;
          const email = verifiedGoogleOfficerEmail(source.oauth.profile, user.email);
          if (!email) return identityRejected;

          // A new officer account may come from Google only when Google hosts
          // the mailbox. Other addresses first prove mailbox ownership with an
          // RCC setup email; after that, Google can be connected from Account
          // (linking needs a fresh session and never happens implicitly).
          if (source.action === 'create-user' && !isGoogleAuthoritativeEmail(source.oauth.profile, email)) {
            return identityRejected;
          }

          // New OAuth accounts were checked against the allowlist before the
          // account-creation transaction. Returning and linking users must
          // still present the email bound to their existing officer account.
          if (source.action !== 'create-user') {
            const local = user.id ? await context.context.internalAdapter.findUserById(user.id) : null;
            if (!local?.emailVerified || normalizeOfficerEmail(local.email) !== email) return identityRejected;
          }
          return;
        }

        if (source.action === 'create-user' && (!user.email || !(await editorRole(user.email)))) {
          return identityRejected;
        }
      },
    },
    rateLimit: {
      enabled: true,
      storage: 'database',
      // Legacy email links put tokens in the path. Keep those values out of
      // stored rate limit keys, even when a legacy request reaches this layer.
      customRules: { '/reset-password/*': false },
    },
    socialProviders:
      clientId && clientSecret
        ? {
            google: {
              clientId,
              clientSecret,
              disableIdTokenSignIn: true,
              getAccountFields: async ({ idToken }, userInfo) => {
                // Better Auth calls this after deriving the OAuth identity
                // from the provider response and before opening any create
                // transaction. It runs for OAuth setup, sign-in and linking.
                const claims = idToken ? await verifyGoogleIdToken({ token: idToken, audience: clientId }) : null;
                const email = verifiedGoogleOfficerEmail(claims ?? undefined, userInfo.email);
                if (!email || !(await editorRole(email))) {
                  throw new APIError('FORBIDDEN', {
                    code: identityRejected.error,
                    message: identityRejected.errorDescription,
                  });
                }
                return undefined;
              },
            },
          }
        : {},
    verification: {
      storeIdentifier: { default: 'plain', overrides: { 'reset-password:': 'hashed' } },
    },
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      minPasswordLength: 12,
      requireEmailVerification: true,
      revokeSessionsOnPasswordReset: true,
      resetPasswordTokenExpiresIn: 15 * 60,
      sendResetPassword: async ({ user, token }) => {
        // Only the email and browser see the raw token. Fragments are omitted
        // from requests to the server; redemption uses the POST body.
        const link = new URL(dashboardPath('/sign-in?reset=1'), baseURL);
        link.hash = new URLSearchParams({ token }).toString();
        await queueOfficerAuthEmail({
          email: user.email,
          secret,
          kind: 'reset',
          siteUrl: emailSiteUrl,
          url: link.href,
        });
      },
    },
    emailVerification: {
      sendOnSignUp: true,
      sendOnSignIn: true,
      expiresIn: 30 * 60,
      sendVerificationEmail: async ({ user, url }) => {
        await queueOfficerAuthEmail({
          email: user.email,
          secret,
          kind: 'verify',
          siteUrl: emailSiteUrl,
          url,
        });
      },
    },
    hooks: {
      before: createAuthMiddleware(async (context) => {
        if (refusesEmailRequest(context.path, emailDeliveryMode())) {
          throw new APIError('SERVICE_UNAVAILABLE', EMAIL_NOT_CONFIGURED);
        }
        if (context.path === '/link-social') {
          // Adding a sign-in method needs a recent sign-in, like the app's
          // own set-password and disconnect actions.
          const session = await getSessionFromCtx(context);
          if (session && !isSessionFresh(session.session.createdAt)) {
            throw new APIError('FORBIDDEN', { code: 'SESSION_NOT_FRESH', message: SESSION_NOT_FRESH_MESSAGE });
          }
        }
        if (context.path === '/reset-password' && context.query?.token !== undefined) {
          throw new APIError('BAD_REQUEST', { message: 'Submit the reset token in the request body.' });
        }
        if (context.path === '/reset-password/:token') {
          throw new APIError('BAD_REQUEST', { message: 'Invalid password reset link.' });
        }
        if (context.path === '/sign-in/magic-link' && context.body && typeof context.body === 'object') {
          const body = context.body as Record<string, unknown>;
          delete body.name;
          // Only the server's own invite call (auth.api, no HTTP request) may
          // mark a link as an invitation with the longer lifetime.
          if (context.request) delete body.metadata;
        }
      }),
    },
    // Driver errors can contain credential data in SQL parameters. Let the
    // route handle unexpected errors without logging their contents.
    logger: { disabled: true },
    // OAuth failures without an errorCallbackURL land on the sign-in page,
    // not Better Auth's built-in /error page (which is not allowlisted).
    onAPIError: { throw: true, errorURL: new URL(dashboardPath('/sign-in'), baseURL).href },
    plugins: [
      magicLink({
        expiresIn: SETUP_LINK_TTL_SECONDS,
        storeToken: 'hashed',
        sendMagicLink: async ({ email, token, metadata }) => {
          const expiresAt =
            (metadata?.invite === true ? await extendInvitationLink(email, token) : undefined) ??
            new Date(Date.now() + SETUP_LINK_TTL_SECONDS * 1000);
          // Like reset links, the token rides in the fragment, which browsers
          // never send to a server: mail scanners that fetch the link can't
          // consume it, and it stays out of request logs. The page redeems
          // it only when the officer clicks (a same-origin server action).
          const link = new URL(dashboardPath('/setup-link'), baseURL);
          link.hash = new URLSearchParams({ token }).toString();

          await queueOfficerAuthEmail({
            email,
            secret,
            siteUrl: emailSiteUrl,
            expiresAt,
            // No sign-in method yet: a new (or re-invited) member, so use the
            // invitation wording. Otherwise they asked for a setup link.
            kind: async (recipient) => {
              const [existing] = await officerDatabase()
                .select({ id: accounts.id })
                .from(accounts)
                .innerJoin(users, eq(users.id, accounts.userId))
                .where(eq(users.email, recipient))
                .limit(1);
              return existing ? 'setup' : 'invite';
            },
            url: link.href,
            eligible: async (recipient) => {
              const [credential] = await officerDatabase()
                .select({ id: accounts.id })
                .from(accounts)
                .innerJoin(users, eq(users.id, accounts.userId))
                .where(
                  and(eq(accounts.providerId, 'credential'), isNotNull(accounts.password), eq(users.email, recipient))
                )
                .limit(1);
              return !credential;
            },
          });
        },
      }),
    ],
    databaseHooks: {
      session: {
        create: {
          before: async (session) => {
            const [officer] = await officerDatabase()
              .select({ email: users.email })
              .from(users)
              .innerJoin(editors, eq(editors.email, users.email))
              .where(and(eq(users.id, session.userId), eq(users.emailVerified, true)));
            if (!officer || !isOfficerEmail(officer.email)) {
              throw new APIError('FORBIDDEN', { message: 'An invited, verified RCC officer email is required.' });
            }
          },
        },
      },
    },
  });
}

let officerAuth: ReturnType<typeof createOfficerAuth> | undefined;

export function getOfficerAuth() {
  return (officerAuth ??= createOfficerAuth());
}
