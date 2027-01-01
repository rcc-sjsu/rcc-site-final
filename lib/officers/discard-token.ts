import { createHmac, timingSafeEqual } from 'node:crypto';
import { normalizeOfficerEmail } from './email';

const DISCARD_WINDOW_MS = 60 * 60 * 1000;

function signature(secret: string, email: string, url: string, expires: number) {
  return createHmac('sha256', secret)
    .update(JSON.stringify(['rcc-officer-image-discard-v1', normalizeOfficerEmail(email), url, expires]))
    .digest();
}

export function signDiscardToken(secret: string, email: string, url: string, now = Date.now()) {
  const expires = now + DISCARD_WINDOW_MS;
  return `${expires}.${signature(secret, email, url, expires).toString('hex')}`;
}

export function verifyDiscardToken(secret: string, email: string, url: string, token: string, now = Date.now()) {
  const match = /^(\d{13})\.([a-f0-9]{64})$/.exec(token);
  if (!match) return false;
  const expires = Number(match[1]);
  return (
    now < expires &&
    expires <= now + DISCARD_WINDOW_MS &&
    timingSafeEqual(signature(secret, email, url, expires), Buffer.from(match[2], 'hex'))
  );
}
