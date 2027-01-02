import { NextResponse, type NextRequest } from 'next/server';
import { routeDashboard } from '@/lib/officers/dashboard-proxy';
import { dashboardOrigin } from '@/lib/officers/dashboard-url';
import { updateSession } from '@/lib/supabase/proxy';

// Lives in src/, next to app/: Next.js only picks up a Proxy file at that level (a root-level proxy.ts is ignored).
export async function proxy(request: NextRequest) {
  // the dashboard's host, and its routes on every other host (404)
  const dashboard = routeDashboard(request, dashboardOrigin);
  if (dashboard) return dashboard;

  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY) {
    return NextResponse.next();
  }

  // update user's auth session; a Supabase outage must not take public pages down with it
  try {
    return await updateSession(request);
  } catch {
    console.error('Supabase session refresh failed.');
    return NextResponse.next();
  }
}

export const config = {
  matcher: [
    /*
     * Match all request paths except for the ones starting with:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     * - static images and fonts
     * Feel free to modify this pattern to include more paths.
     */
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|avif|ico|woff2?)$).*)',
  ],
};
