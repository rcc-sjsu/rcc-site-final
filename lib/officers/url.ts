import { isAllowedSupabaseImageHost, SUPABASE_PUBLIC_OBJECT_PATH } from '../supabase/image-hosts';

export function safeExternalUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}

export function safeImageUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  if (raw.startsWith('/') && !raw.startsWith('//') && !raw.includes('\\')) return raw;
  return safeExternalUrl(raw);
}

// Listing covers render through next/image on public pages, which throws for
// hosts missing from next.config.ts `images.remotePatterns`. Accept only
// same-origin static paths and public Storage objects on the configured
// Supabase projects (the same hosts next.config.ts allows), so one bad
// listing cannot take down /events or the home page.

export function safeListingImageUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  if (raw.startsWith('/')) {
    return /^\/(?!\/)[A-Za-z0-9._~\-/]+$/.test(raw) && !raw.split('/').includes('..') ? raw : null;
  }
  try {
    const parsed = new URL(raw);
    const hostname = parsed.hostname.toLowerCase();
    if (
      parsed.protocol !== 'https:' ||
      parsed.username ||
      parsed.password ||
      parsed.port ||
      !isAllowedSupabaseImageHost(hostname, process.env) ||
      !parsed.pathname.startsWith(SUPABASE_PUBLIC_OBJECT_PATH)
    ) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function safeAmbassadorHeadshotUrl(raw: string | null | undefined) {
  return raw && !raw.startsWith('/') ? safeListingImageUrl(raw) : null;
}

export function safeLinkedInUrl(raw: string | null | undefined) {
  const safe = safeHttpsUrl(raw);
  if (!safe) return null;
  const url = new URL(safe);
  return ['www.linkedin.com', 'linkedin.com'].includes(url.hostname) && !url.username && !url.password && !url.port
    ? safe
    : null;
}

export function safeHttpsUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}

// Rejects anything a browser could read as a protocol-relative or
// backslash-normalized URL ("//host", "/\\host"), plus control characters
// such as tab and newline, which URL parsers strip before resolving.
function isUnsafeRedirectPath(path: string) {
  return !path.startsWith('/') || path.startsWith('//') || /^\/\\/.test(path) || /[\\\u0000-\u001f\u007f]/.test(path);
}

export function safeInternalRedirect(raw: string | null | undefined, fallback = '/'): string {
  if (!raw || isUnsafeRedirectPath(raw)) return fallback;
  try {
    const base = 'https://local.invalid';
    const parsed = new URL(raw, base);
    if (parsed.origin !== base) return fallback;
    const normalized = `${parsed.pathname}${parsed.search}${parsed.hash}`;
    // Dot segments and percent-encoded dots ("/.//x", "/%2e//x") normalize
    // to "//x", so check the path we return, not only the input.
    return isUnsafeRedirectPath(normalized) ? fallback : normalized;
  } catch {
    return fallback;
  }
}
