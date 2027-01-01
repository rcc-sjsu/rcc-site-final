import { readBodyWithLimit, RequestBodyError } from '../request-body';
import { LISTING_IMAGE_MAX_BYTES, ListingImageError } from './storage';

// Room for the multipart boundaries, part headers, and the `kind` field.
export const UPLOAD_REQUEST_MAX_BYTES = LISTING_IMAGE_MAX_BYTES + 64 * 1024;

/**
 * Rejects cross-site uploads. Browsers send Origin on every POST from fetch,
 * and Sec-Fetch-Site where supported; either one naming another site fails.
 * `allowedOrigins` holds the request origin and the configured public origin,
 * which differ behind a proxy that rewrites the Host header.
 */
export function isSameOriginUpload(headers: Headers, allowedOrigins: (string | undefined)[]) {
  const allowed = new Set<string>();
  for (const candidate of allowedOrigins) {
    if (!candidate) continue;
    try {
      allowed.add(new URL(candidate).origin);
    } catch {
      // Ignore malformed configuration values.
    }
  }

  const fetchSite = headers.get('sec-fetch-site');
  if (fetchSite && fetchSite !== 'same-origin') return false;

  const origin = headers.get('origin');
  if (origin === null) return true;
  try {
    return allowed.has(new URL(origin).origin);
  } catch {
    return false;
  }
}

/** Parses a multipart upload of at most `maxBytes`. */
export async function readUploadForm(request: Request, maxBytes = UPLOAD_REQUEST_MAX_BYTES): Promise<FormData> {
  const contentType = request.headers.get('content-type') ?? '';
  if (!/^multipart\/form-data;\s*boundary=/i.test(contentType)) {
    throw new ListingImageError('Send the image as multipart form data.', 415);
  }

  let body: Uint8Array<ArrayBuffer>;
  try {
    body = await readBodyWithLimit(request, maxBytes);
  } catch (error) {
    if (!(error instanceof RequestBodyError)) throw error;
    throw new ListingImageError(
      error.status === 413 ? 'Choose an image that is 5 MB or smaller.' : 'The upload was interrupted. Try again.',
      error.status
    );
  }
  if (body.byteLength === 0) throw new ListingImageError('Select an image file to upload.', 400);

  try {
    return await new Response(body, { headers: { 'content-type': contentType } }).formData();
  } catch {
    throw new ListingImageError('Send the image as multipart form data.', 400);
  }
}
