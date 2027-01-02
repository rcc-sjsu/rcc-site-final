import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NextRequest } from 'next/server';
import { routeDashboard } from '../lib/officers/dashboard-proxy';
import { dashboardPath, dashboardUrls, DEV_DASHBOARD_URL } from '../lib/officers/dashboard-url';

const dashboard = 'https://dashboard.example.org';

test('dashboard URLs have no /dashboard prefix and links to the site are absolute', () => {
  const urls = dashboardUrls({ dashboardUrl: `${dashboard}/` });
  assert.equal(urls.dashboardOrigin, dashboard);
  assert.equal(urls.siteOrigin, 'https://example.org');
  assert.equal(urls.dashboardPath(), '/');
  assert.equal(urls.dashboardPath('/sign-in?reset=1'), '/sign-in?reset=1');
  assert.equal(urls.dashboardPath('?view=account'), '/?view=account');
  assert.equal(urls.dashboardHref('?view=account'), `${dashboard}/?view=account`);
  assert.equal(urls.siteHref('/ambassadors?semester=2026-fall'), 'https://example.org/ambassadors?semester=2026-fall');

  assert.equal(
    dashboardUrls({ dashboardUrl: 'https://officers.example.org', siteUrl: 'https://www.example.org' }).siteOrigin,
    'https://www.example.org'
  );
  for (const dashboardUrl of ['', 'not a url', 'javascript:alert(1)', 'ftp://dashboard.example.org']) {
    const none = dashboardUrls({ dashboardUrl });
    assert.equal(none.dashboardOrigin, null, dashboardUrl);
    assert.equal(none.dashboardHref('/'), null, dashboardUrl);
  }
});

test('outside production the dashboard defaults to dashboard.localhost', () => {
  assert.equal(DEV_DASHBOARD_URL, 'http://dashboard.localhost:3000');
  assert.equal(dashboardUrls({ dashboardUrl: DEV_DASHBOARD_URL }).siteOrigin, 'http://localhost:3000');
  assert.equal(dashboardPath('/events/3'), '/events/3');
});

test('the proxy serves the dashboard host from the root', () => {
  const run = (url: string) => routeDashboard(new NextRequest(url), dashboard) ?? new Response(null);
  const rewrite = (url: string) => run(url).headers.get('x-middleware-rewrite');

  assert.equal(rewrite(`${dashboard}/?view=members`), `${dashboard}/dashboard?view=members`);
  assert.equal(rewrite(`${dashboard}/events/12`), `${dashboard}/dashboard/events/12`);
  // router payloads for dashboard pages are rewritten with them
  assert.equal(
    rewrite(`${dashboard}/events.segments/_tree.segment.rsc`),
    `${dashboard}/dashboard/events.segments/_tree.segment.rsc`
  );
  // the old /dashboard paths are gone here too: /dashboard/dashboard/… matches no route
  assert.equal(rewrite(`${dashboard}/dashboard/sign-in`), `${dashboard}/dashboard/dashboard/sign-in`);

  // the auth and upload APIs and public files keep their paths
  for (const path of ['/api/auth/get-session', '/api/officers/upload', '/email/header.jpg', '/robots.txt']) {
    const response = run(`${dashboard}${path}`);
    assert.equal(response.headers.get('x-middleware-rewrite'), null, path);
    assert.equal(response.headers.get('location'), null, path);
  }

  // routing follows the Host header (what the browser asked for), not the server's own address
  const behindServer = routeDashboard(
    new NextRequest('http://127.0.0.1:3000/events/12', { headers: { host: 'dashboard.example.org' } }),
    dashboard
  );
  assert.equal(new URL(behindServer?.headers.get('x-middleware-rewrite') ?? '').pathname, '/dashboard/events/12');
});

test('the dashboard and its APIs answer 404 on every other host', () => {
  for (const origin of [dashboard, null]) {
    for (const path of [
      '/dashboard',
      '/dashboard/sign-in?reset=1',
      '/officers/sign-in',
      '/api/auth/get-session',
      '/api/officers/upload',
    ]) {
      const response = routeDashboard(new NextRequest(`https://example.org${path}`), origin);
      const target = new URL(response?.headers.get('x-middleware-rewrite') ?? 'https://x/none');
      assert.equal(target.pathname, '/_no-dashboard-here', `${origin} ${path}`);
      assert.equal(target.search, '', `${origin} ${path}`);
      assert.equal(response?.headers.get('location'), null, `${origin} ${path}`);
    }
  }
  // public pages and APIs on the site are left alone
  for (const path of ['/events', '/dashboards', '/api/contact'])
    assert.equal(routeDashboard(new NextRequest(`https://example.org${path}`), dashboard), null, path);
});
