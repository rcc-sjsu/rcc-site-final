import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderOfficerEmail } from '../lib/officers/email-templates';

const url = 'https://dashboard.rcc.example/setup-link#token=abc"><script>x</script>';

test('every officer email has a subject, html and text part with the action link', () => {
  for (const kind of ['invite', 'setup', 'reset', 'verify'] as const) {
    const m = renderOfficerEmail({ kind, url, siteUrl: 'https://rcc.example/some/path', role: 'editor' });
    assert.ok(m.subject.length > 10);
    assert.ok(m.text.includes(url), `${kind}: raw link in text part`);
    assert.ok(!m.html.includes('<script>'), `${kind}: link is escaped in html`);
    assert.ok(m.html.includes('src="cid:rcc-header"'), `${kind}: header image is embedded inline`);
    assert.ok(m.html.includes('src="cid:rcc-meadow"'), `${kind}: meadow image is embedded inline`);
    const preview = renderOfficerEmail({ kind, url, siteUrl: 'https://rcc.example/x', role: 'editor', images: 'url' });
    assert.ok(
      preview.html.includes('https://rcc.example/email/header.jpg'),
      `${kind}: previews load images from the site`
    );
    // the sign-in link goes to the dashboard's host (its dev default here)
    assert.ok(m.html.includes('http://dashboard.localhost:3000/sign-in'), `${kind}: sign-in link`);
  }
});

test('invite names the role with the right article', () => {
  assert.match(
    renderOfficerEmail({ kind: 'invite', url, siteUrl: 'https://x.test', role: 'editor' }).html,
    /as an <strong>Editor/
  );
  assert.match(
    renderOfficerEmail({ kind: 'invite', url, siteUrl: 'https://x.test', role: 'admin' }).html,
    /as an <strong>Admin/
  );
});

test('inline attachments match the cid references', async () => {
  const { INLINE_EMAIL_IMAGES } = await import('../lib/officers/email-templates');
  assert.deepEqual(INLINE_EMAIL_IMAGES.map((a) => a.content_id).sort(), ['rcc-header', 'rcc-meadow']);
  for (const a of INLINE_EMAIL_IMAGES) {
    assert.ok(
      Buffer.from(a.content, 'base64')
        .subarray(0, 3)
        .equals(Buffer.from([0xff, 0xd8, 0xff]))
    );
  }
});

test('setup and invite emails state when the link expires', async () => {
  const { linkExpiryText } = await import('../lib/officers/email-templates');
  const now = Date.parse('2027-01-01T20:00:00Z');
  assert.equal(linkExpiryText(new Date(now + 15 * 60_000), now), 'in 15 minutes');
  assert.equal(linkExpiryText(undefined, now), 'in 15 minutes');
  // invitations last a week and show the date in campus time
  assert.match(linkExpiryText(new Date('2027-01-08T20:00:00Z'), now), /^on Friday, January 8.* 12:00\sPM PST$/);

  const invite = renderOfficerEmail({
    kind: 'invite',
    url,
    siteUrl: 'https://x.test',
    role: 'editor',
    expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60_000),
  });
  assert.match(invite.text, /expires on \w+day, /);
  assert.match(invite.text, /continue with the Google account/);
});
