// Shared by next.config.ts (no path aliases there) and the listing image
// validator, so both allow exactly the same Supabase Storage hosts.

export const SUPABASE_PUBLIC_OBJECT_PATH = '/storage/v1/object/public/';

/** The wildcard used only when no Supabase URL is configured at build time. */
export const SUPABASE_WILDCARD_HOST = '*.supabase.co';

/**
 * Hostnames of the configured Supabase projects: RCC_SUPABASE_URL (listing
 * covers) and NEXT_PUBLIC_SUPABASE_URL (ambassador headshots). Empty when
 * neither is set or valid.
 */
export function configuredSupabaseHosts(env: Record<string, string | undefined>): string[] {
  const hosts = new Set<string>();
  for (const raw of [env.RCC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_URL]) {
    const value = raw?.trim();
    if (!value) continue;
    try {
      const url = new URL(value);
      if (url.protocol === 'https:' && url.hostname && !url.port) hosts.add(url.hostname.toLowerCase());
    } catch {
      // Ignore malformed values; the app reports them where they are used.
    }
  }
  return [...hosts];
}

/**
 * next/image remote patterns for Supabase Storage public objects. Pinned to
 * the configured projects so the image optimizer cannot be pointed at files
 * in someone else's Supabase project; falls back to the wildcard only when no
 * project URL is configured (local builds without env).
 */
export function supabaseImageRemotePatterns(env: Record<string, string | undefined>) {
  const hosts = configuredSupabaseHosts(env);
  return (hosts.length ? hosts : [SUPABASE_WILDCARD_HOST]).map((hostname) => ({
    protocol: 'https' as const,
    hostname,
    pathname: `${SUPABASE_PUBLIC_OBJECT_PATH}**`,
  }));
}

/** Whether next/image (configured from the same env) will serve this hostname. */
export function isAllowedSupabaseImageHost(hostname: string, env: Record<string, string | undefined>) {
  const host = hostname.toLowerCase();
  const hosts = configuredSupabaseHosts(env);
  return hosts.length ? hosts.includes(host) : /^[a-z0-9-]+\.supabase\.co$/.test(host);
}
