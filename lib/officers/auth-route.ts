import { isAllowedOfficerAuthRequest, officerAuthPath } from './auth-policy';
import { OfficerDatabaseConfigurationError } from './db';

const privateHeaders = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' };

/**
 * The /api/auth route: answers legacy email links, refuses every Better Auth
 * endpoint the officer UI doesn't use (404), and forwards the rest.
 */
export function createOfficerAuthRoute(getHandler: () => (request: Request) => Promise<Response>) {
  return async function handler(request: Request): Promise<Response> {
    const path = officerAuthPath(request.url);

    // Old links carried the token in the request URL. They were invalidated
    // (reset, by migration) or have expired (setup links last 15 minutes);
    // send the officer to request a new one without touching the token.
    if (request.method === 'GET' && path?.startsWith('/reset-password/')) {
      return redirect('/dashboard/sign-in?error=INVALID_TOKEN');
    }
    if (request.method === 'GET' && path === '/magic-link/verify') {
      return redirect('/dashboard/sign-in?error=LINK_REPLACED');
    }

    if (!isAllowedOfficerAuthRequest(request.method, request.url)) {
      return Response.json({ message: 'Not found.' }, { status: 404, headers: privateHeaders });
    }

    if (!process.env.RCC_DATABASE_URL) {
      return Response.json({ message: 'Officer sign-in is unavailable.' }, { status: 503, headers: privateHeaders });
    }

    try {
      const response = await getHandler()(request);
      const headers = new Headers(response.headers);
      for (const [key, value] of Object.entries(privateHeaders)) headers.set(key, value);
      return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
    } catch (error) {
      if (error instanceof OfficerDatabaseConfigurationError) {
        console.error(error.message);
        return Response.json({ message: 'Officer sign-in is unavailable.' }, { status: 503, headers: privateHeaders });
      }
      console.error('An officer authentication request failed.');
      return Response.json({ message: 'Officer sign-in is unavailable.' }, { status: 500, headers: privateHeaders });
    }
  };
}

function redirect(location: string) {
  return new Response(null, { status: 303, headers: { ...privateHeaders, Location: location } });
}
