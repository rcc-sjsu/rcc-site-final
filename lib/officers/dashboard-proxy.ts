import { NextResponse, type NextRequest } from 'next/server';

/**
 * Files served from public/ (robots.txt, email images, …) keep their own path on every host. Router payloads
 * (`/events.rsc`, `/events.segments/….segment.rsc`) are dashboard pages and get rewritten like them.
 */
const looksLikeFile = (pathname: string) =>
  /\/[^/]+\.[a-z0-9]+$/i.test(pathname) && !/\.(?:rsc|segment\.rsc)$/.test(pathname);

/** The dashboard's routes and APIs, which answer only on the dashboard host. */
const DASHBOARD_ONLY = /^\/(?:dashboard|officers|api\/auth|api\/officers)(?:\/|$)/;

/** Any path no route matches: the site's own 404 page, with a 404 status. */
const NOT_FOUND_PATH = '/_no-dashboard-here';

/**
 * Serves the dashboard from the root of its own host (dashboard.…/events/12 → /dashboard/events/12) and
 * answers 404 for its routes anywhere else. Returns null when the request isn't the dashboard's business.
 */
export function routeDashboard(request: NextRequest, dashboardOrigin: string | null): NextResponse | null {
  const { pathname } = request.nextUrl;
  // the Host header: behind `next start` request.nextUrl carries the server's own address instead
  const host = request.headers.get('host') ?? request.nextUrl.host;

  if (!dashboardOrigin || host !== new URL(dashboardOrigin).host) {
    if (!DASHBOARD_ONLY.test(pathname)) return null;
    const url = request.nextUrl.clone();
    url.pathname = NOT_FOUND_PATH;
    url.search = '';
    return NextResponse.rewrite(url);
  }

  // the auth and upload APIs, and public files, are served as they are
  if (pathname.startsWith('/api/') || looksLikeFile(pathname)) return NextResponse.next();
  // /dashboard/… here becomes /dashboard/dashboard/…, which doesn't exist: the old paths are gone
  const url = request.nextUrl.clone();
  url.pathname = pathname === '/' ? '/dashboard' : `/dashboard${pathname}`;
  return NextResponse.rewrite(url);
}
