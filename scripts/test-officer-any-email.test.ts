import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isOfficerEmail } from '../lib/officers/email';
import { verifiedGoogleOfficerEmail } from '../lib/officers/google-identity';

test('any well-formed email can be an officer address', () => {
  for (const email of ['a@sjsu.edu', 'rcc.sjsu@gmail.com', 'Person@Example.org', 'x.y+z@sub.school.edu']) {
    assert.equal(isOfficerEmail(email), true, email);
  }
  for (const email of ['', 'no-at', 'a@b', 'a@@b.com', 'a b@c.com', 'a@b\n.com', 'a@b.', `${'a'.repeat(250)}@b.com`]) {
    assert.equal(isOfficerEmail(email), false, JSON.stringify(email));
  }
});

test('Google sign-in accepts any verified email that matches the mapped address', () => {
  const profile = (email: string, extra: Record<string, unknown> = {}) => ({ email, email_verified: true, ...extra });
  assert.equal(verifiedGoogleOfficerEmail(profile('Someone@Gmail.com'), 'someone@gmail.com'), 'someone@gmail.com');
  assert.equal(verifiedGoogleOfficerEmail(profile('a@sjsu.edu', { hd: 'sjsu.edu' }), 'a@sjsu.edu'), 'a@sjsu.edu');
  assert.equal(
    verifiedGoogleOfficerEmail(profile('a@company.com', { hd: 'company.com' }), 'a@company.com'),
    'a@company.com'
  );
  // unverified, mismatched or missing emails are still refused
  assert.equal(verifiedGoogleOfficerEmail({ email: 'a@gmail.com', email_verified: false }, 'a@gmail.com'), undefined);
  assert.equal(verifiedGoogleOfficerEmail(profile('a@gmail.com'), 'b@gmail.com'), undefined);
  assert.equal(verifiedGoogleOfficerEmail(undefined, 'a@gmail.com'), undefined);
});

test('Google creates new officer accounts only for mailboxes Google hosts', async () => {
  const { isGoogleAuthoritativeEmail } = await import('../lib/officers/google-identity');
  assert.equal(isGoogleAuthoritativeEmail({}, 'someone@gmail.com'), true);
  assert.equal(isGoogleAuthoritativeEmail({}, 'someone@googlemail.com'), true);
  assert.equal(isGoogleAuthoritativeEmail({ hd: 'sjsu.edu' }, 'someone@sjsu.edu'), true);
  assert.equal(isGoogleAuthoritativeEmail({ hd: 'SJSU.edu' }, 'someone@sjsu.edu'), true);
  // A Google account registered on an outside mailbox proves only past ownership.
  assert.equal(isGoogleAuthoritativeEmail({}, 'someone@example.org'), false);
  assert.equal(isGoogleAuthoritativeEmail({ hd: 'other.edu' }, 'someone@sjsu.edu'), false);
  assert.equal(isGoogleAuthoritativeEmail({ hd: 'gmail.com' }, 'someone@evilgmail.com'), false);
});
