import { betterAuth } from 'better-auth/minimal';
import { APIError, createAuthMiddleware, getSessionFromCtx } from 'better-auth/api';
import { magicLink } from 'better-auth/plugins';
import { verifyGoogleIdToken } from 'better-auth/social-providers';
import { drizzleAdapter } from '@better-auth/drizzle-adapter';
import { and, eq, isNotNull } from 'drizzle-orm';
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
import { accounts, authSchema, editors, users } from './schema';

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
  const { baseURL, secret } = officerAuthConfig(process.env);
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
        const link = new URL('/dashboard/sign-in?reset=1', baseURL);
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
        if (
          context.path === '/sign-in/magic-link' &&
          context.body &&
          typeof context.body === 'object' &&
          'name' in context.body
        ) {
          delete (context.body as Record<string, unknown>).name;
        }
      }),
    },
    // Driver errors can contain credential data in SQL parameters. Let the
    // route handle unexpected errors without logging their contents.
    logger: { disabled: true },
    // OAuth failures without an errorCallbackURL land on the sign-in page,
    // not Better Auth's built-in /error page (which is not allowlisted).
    onAPIError: { throw: true, errorURL: new URL('/dashboard/sign-in', baseURL).href },
    plugins: [
      magicLink({
        expiresIn: 900,
        storeToken: 'hashed',
        sendMagicLink: async ({ email, token }) => {
          // Like reset links, the token rides in the fragment, which browsers
          // never send to a server: mail scanners that fetch the link can't
          // consume it, and it stays out of request logs. The page redeems
          // it only when the officer clicks (a same-origin server action).
          const link = new URL('/dashboard/setup-link', baseURL);
          link.hash = new URLSearchParams({ token }).toString();

          await queueOfficerAuthEmail({
            email,
            secret,
            siteUrl: emailSiteUrl,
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
