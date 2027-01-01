import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderOfficerEmail } from '../lib/officers/email-templates';

const url = 'https://rcc.example/dashboard/setup-link#token=abc"><script>x</script>';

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
    assert.ok(m.html.includes('https://rcc.example/dashboard/sign-in'));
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
  assert.match(
    renderOfficerEmail({ kind: 'invite', url, siteUrl: 'https://x.test', role: 'visitor' }).html,
    /as a <strong>Visitor/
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
