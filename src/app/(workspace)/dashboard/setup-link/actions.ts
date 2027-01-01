'use server';

import { cookies, headers } from 'next/headers';
import { parseSetCookieHeader, toCookieOptions } from 'better-auth/cookies';
import { getOfficerAuth } from '@/lib/officers/auth';

export type SetupLinkResult = { ok: true } | { ok: false; message: string };

const INVALID_LINK: SetupLinkResult = {
  ok: false,
  message: 'This setup link is invalid, expired, or already used. Request a new one.',
};

/**
 * Redeems a password-setup (magic) link token. The officer submits it from the
 * setup-link page with an explicit click: a same-origin POST (server actions
 * check the Origin header), so a mail scanner that only fetches the link can't
 * consume it, and the token never appears in a URL the server sees.
 *
 * Better Auth's magic-link verify still does the work: single use (consumed
 * atomically), 15-minute expiry, hashed storage, the officer allowlist on
 * session creation. Its session cookie is copied onto this response.
 */
export async function redeemSetupLink(token: unknown): Promise<SetupLinkResult> {
  // Better Auth issues 32 letters; reject anything else before touching the database.
  if (typeof token !== 'string' || !/^[A-Za-z]{32}$/.test(token)) return INVALID_LINK;

  let setCookie: string | null | undefined;
  try {
    const { headers: responseHeaders } = await getOfficerAuth().api.magicLinkVerify({
      query: { token },
      headers: await headers(),
      returnHeaders: true,
    });
    setCookie = responseHeaders?.get('set-cookie');
  } catch {
    // Invalid or used tokens surface as a redirect error; details stay out of logs and responses.
    return INVALID_LINK;
  }
  if (!setCookie) return INVALID_LINK;

  const cookieStore = await cookies();
  for (const [name, attributes] of parseSetCookieHeader(setCookie)) {
    if (name) cookieStore.set(name, attributes.value, toCookieOptions(attributes));
  }
  return { ok: true };
}
