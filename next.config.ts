import type { NextConfig } from 'next';
import { supabaseImageRemotePatterns } from './lib/supabase/image-hosts';

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // The officer pages moved from /officers to /dashboard; links in emails that
  // were already sent keep working (the browser carries the #token along).
  async redirects() {
    return [{ source: '/officers/:path*', destination: '/dashboard/:path*', permanent: false }];
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
          // Deliberately minimal: no script-src or form-action, which would
          // break the inline theme script, Google OAuth, and server actions.
          { key: 'Content-Security-Policy', value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'" },
        ],
      },
      {
        source: '/officers/:path*',
        headers: [{ key: 'Referrer-Policy', value: 'no-referrer' }],
      },
      {
        source: '/dashboard/:path*',
        headers: [{ key: 'Referrer-Policy', value: 'no-referrer' }],
      },
      {
        source: '/api/auth/:path*',
        headers: [{ key: 'Referrer-Policy', value: 'no-referrer' }],
      },
    ];
  },
  images: {
    // serve AVIF where supported (much smaller than WebP for photos), falling back to WebP
    formats: ['image/avif', 'image/webp'],
    remotePatterns: [
      // Supabase Storage public objects (ambassador headshots, listing covers), pinned at build time to the
      // projects in RCC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_URL; '*.supabase.co' only when neither is set
      ...supabaseImageRemotePatterns(process.env),
      {
        protocol: 'https',
        hostname: 'scontent-sjc3-1.cdninstagram.com',
      },
      {
        protocol: 'https',
        hostname: 'graph.instagram.com',
      },
      {
        protocol: 'https',
        hostname: '**.cdninstagram.com',
      },
    ],
  },
};

export default nextConfig;
