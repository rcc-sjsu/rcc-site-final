/**
 * Where the officer dashboard lives: on a host of its own, served from the root. dashboard.…/events/12 is
 * app/(workspace)/dashboard/events/12; src/proxy.ts does the mapping, and /dashboard paths exist nowhere.
 *
 * NEXT_PUBLIC_RCC_DASHBOARD_URL names the host (e.g. https://dashboard.responsiblecomputing.club). Outside
 * production it defaults to http://dashboard.localhost:3000. A production build without it has no dashboard.
 * NEXT_PUBLIC_ values are inlined at build time: set it per Vercel environment (or per branch domain).
 *
 * Safe to import anywhere: proxy, server and client code.
 */

export const DEV_DASHBOARD_URL = 'http://dashboard.localhost:3000';

export type DashboardUrls = {
  /** Origin of the dashboard's host, or null when this build has none. */
  dashboardOrigin: string | null;
  /** Origin of the public site: NEXT_PUBLIC_RCC_SITE_URL, else the dashboard host minus its first label. */
  siteOrigin: string | null;
  /** A dashboard URL for links inside the dashboard: `path` is '/', '/sign-in?x=1' or '?view=account'. */
  dashboardPath: (path?: string) => string;
  /** An absolute dashboard URL for links from outside it (the public site, emails), or null without one. */
  dashboardHref: (path?: string) => string | null;
  /** A public-site URL for links from inside the dashboard. */
  siteHref: (path: string) => string;
};

function httpOrigin(value: string | undefined) {
  if (!value?.trim()) return null;
  try {
    const url = new URL(value.trim());
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.origin : null;
  } catch {
    return null;
  }
}

/** dashboard.example.org → example.org */
function parentOrigin(origin: string) {
  const url = new URL(origin);
  const labels = url.hostname.split('.');
  if (labels.length < 2) return null;
  url.hostname = labels.slice(1).join('.');
  return url.origin;
}

export function dashboardUrls(env: { dashboardUrl?: string; siteUrl?: string }): DashboardUrls {
  const dashboardOrigin = httpOrigin(env.dashboardUrl);
  const siteOrigin = httpOrigin(env.siteUrl) ?? (dashboardOrigin ? parentOrigin(dashboardOrigin) : null);

  const dashboardPath = (path = '/') =>
    path.startsWith('?') || path.startsWith('#') ? `/${path}` : path.startsWith('/') ? path : `/${path}`;

  return {
    dashboardOrigin,
    siteOrigin,
    dashboardPath,
    dashboardHref: (path) => (dashboardOrigin ? dashboardOrigin + dashboardPath(path) : null),
    siteHref: (path) => (siteOrigin ? siteOrigin + path : path),
  };
}

// Written out in full so Next.js inlines them into client bundles.
const urls = dashboardUrls({
  dashboardUrl:
    process.env.NEXT_PUBLIC_RCC_DASHBOARD_URL ||
    (process.env.NODE_ENV === 'production' ? undefined : DEV_DASHBOARD_URL),
  siteUrl: process.env.NEXT_PUBLIC_RCC_SITE_URL,
});

export const { dashboardOrigin, siteOrigin, dashboardPath, dashboardHref, siteHref } = urls;
