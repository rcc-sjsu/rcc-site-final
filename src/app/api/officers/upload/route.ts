import { dashboardOrigin } from '@/lib/officers/dashboard-url';
import { readBodyWithLimit } from '@/lib/request-body';
import { NextResponse, type NextRequest } from 'next/server';
import { getOfficerAccess } from '@/lib/officers/access';
import { canEditListings } from '@/lib/officers/email';
import { signDiscardToken, verifyDiscardToken } from '@/lib/officers/discard-token';
import {
  discardListingImage,
  isSupabaseUploadConfigured,
  isUploadedListingImage,
  LISTING_IMAGE_MAX_BYTES,
  ListingImageError,
  uploadListingImage,
} from '@/lib/officers/storage';
import { isSameOriginUpload, readUploadForm } from '@/lib/officers/upload';

const responseHeaders = {
  'Cache-Control': 'no-store',
  'Referrer-Policy': 'no-referrer',
};

function json(body: Record<string, string>, status: number) {
  return NextResponse.json(body, { status, headers: responseHeaders });
}

/** Same-origin, signed-in editor or admin, with uploads configured; or the error response. */
async function authorizeUpload(request: NextRequest) {
  if (
    !isSameOriginUpload(request.headers, [
      request.nextUrl.origin,
      process.env.BETTER_AUTH_URL,
      dashboardOrigin ?? undefined,
    ])
  ) {
    return json({ error: 'Invalid request origin.' }, 403);
  }

  let access: Awaited<ReturnType<typeof getOfficerAccess>>;
  try {
    access = await getOfficerAccess();
  } catch {
    return json({ error: 'Officer access could not be checked. Try again in a moment.' }, 503);
  }
  if (!access) return json({ error: 'Sign in required.' }, 401);
  if (!canEditListings(access.role)) return json({ error: 'You don’t have permission to edit.' }, 403);

  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret || !isSupabaseUploadConfigured()) {
    return json({ error: 'Image uploads are not configured yet.' }, 503);
  }
  return { email: access.email, secret };
}

export async function POST(request: NextRequest) {
  const access = await authorizeUpload(request);
  if (access instanceof NextResponse) return access;

  try {
    const form = await readUploadForm(request);

    const kind = form.get('kind');
    if (kind !== 'event' && kind !== 'opportunity' && kind !== 'ambassador') {
      return json({ error: 'Choose event, opportunity, or ambassador.' }, 400);
    }

    const file = form.get('file');
    if (!(file instanceof File)) {
      return json({ error: 'Select an image file to upload.' }, 400);
    }
    if (file.size === 0 || file.size > LISTING_IMAGE_MAX_BYTES) {
      return json({ error: 'Choose an image that is 5 MB or smaller.' }, 413);
    }

    const url = await uploadListingImage(kind, file);
    return json({ url, discardToken: signDiscardToken(access.secret, access.email, url) }, 200);
  } catch (error) {
    if (error instanceof ListingImageError) return json({ error: error.message }, error.status);
    // Storage client errors can include request details; keep them out of
    // responses and logs.
    console.error('Officer listing image upload failed.');
    return json({ error: 'Unable to upload the image right now. Try again in a moment.' }, 502);
  }
}

/**
 * Discards an uploaded image that was never saved (the officer removed or
 * replaced it, or cancelled the form). Images in use by listings or ambassadors are kept.
 */
export async function DELETE(request: NextRequest) {
  const access = await authorizeUpload(request);
  if (access instanceof NextResponse) return access;

  let url: unknown;
  let discardToken: unknown;
  try {
    const body = await readBodyWithLimit(request, 4096);
    const payload = JSON.parse(new TextDecoder().decode(body)) as { url?: unknown; discardToken?: unknown } | null;
    url = payload?.url;
    discardToken = payload?.discardToken;
  } catch {
    return json({ error: 'Invalid request.' }, 400);
  }
  if (typeof url !== 'string' || url.length > 2000 || !isUploadedListingImage(url)) {
    return json({ error: 'Invalid image.' }, 400);
  }

  if (typeof discardToken !== 'string' || !verifyDiscardToken(access.secret, access.email, url, discardToken)) {
    return json({ error: 'Invalid or expired image discard token.' }, 403);
  }

  const status = await discardListingImage(url, true);
  if (status === 'deleted' || status === 'kept') return json({ status }, 200);
  return json({ error: 'Unable to remove the image right now.' }, status === 'unavailable' ? 503 : 502);
}
