import type { NextConfig } from 'next';

const isDev = process.env.NODE_ENV === 'development';
const supabaseOrigin = process.env.NEXT_PUBLIC_SUPABASE_URL ? new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).origin : '';
const supabaseHost = supabaseOrigin ? new URL(supabaseOrigin).hostname : '';

/**
 * Scripts need 'unsafe-inline' for Next.js's inline bootstrap; development also needs 'unsafe-eval'. The browser only
 * talks to this site and to Supabase (auth, data and storage). n8n is called from the server, never from the browser.
 */
const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ''} https://va.vercel-scripts.com`,
  "style-src 'self' 'unsafe-inline'",
  ['img-src', "'self'", 'data:', 'blob:', supabaseOrigin].filter(Boolean).join(' '),
  "font-src 'self' data:",
  ['connect-src', "'self'", supabaseOrigin, supabaseOrigin.replace('https://', 'wss://'), 'https://va.vercel-scripts.com'].filter(Boolean).join(' '),
  "frame-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

const securityHeaders = [
  { key: 'Content-Security-Policy', value: contentSecurityPolicy },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
];

// Public marketing pages set their own, stricter policy in their route handlers, and forms must be allowed in frames.
const PUBLIC_MARKETING = '/((?!e/|f/|p/|n/|marketing/).*)';

// Customers can put landing pages on their own domain. Only switched on when this is set: a comma separated list of
// the hosts that show this website itself. Every other host then shows the landing pages connected to it.
const siteHosts = (process.env.MARKETING_SITE_HOSTS ?? '').split(',').map((host) => host.trim().replace(/[.]/g, '\\.')).filter(Boolean);

const nextConfig: NextConfig = {
  poweredByHeader: false,
  serverExternalPackages: ['@react-pdf/renderer', 'nodemailer', 'web-push'],
  // Room for picture uploads in the marketing library (4 MB, checked again on the server).
  experimental: { serverActions: { bodySizeLimit: '4.4mb' } },
  async rewrites() {
    if (!siteHosts.length) return [];
    const others = [{ type: 'host' as const, value: `(${[...siteHosts, '.*\\.vercel\\.app', 'localhost', '127\\.0\\.0\\.1'].join('|')})` }];
    return { beforeFiles: [{ source: '/', missing: others, destination: '/p/_domain' }, { source: '/:slug([a-z0-9-]+)', missing: others, destination: '/p/_domain/:slug' }], afterFiles: [], fallback: [] };
  },
  images: {
    // 80 is requested by the 3D gallery (src/lib/gallery/texture-url.ts); Next refuses qualities not listed here.
    qualities: [75, 80],
    remotePatterns: supabaseHost
      ? [{ protocol: 'https', hostname: supabaseHost, pathname: '/storage/v1/object/public/**' }]
      : [],
  },
  async headers() {
    return [
      { source: PUBLIC_MARKETING, headers: securityHeaders },
      // The marketing screens show product pictures and emails with pictures from any shop. Scripts stay as strict.
      { source: '/studio/marketing/:path*', headers: securityHeaders.map((h) => (h.key === 'Content-Security-Policy' ? { ...h, value: h.value.replace('img-src ', 'img-src https: ') } : h)) },
      // The scripts that other websites load, and the notification service worker, must always be fresh.
      { source: '/marketing/:path*', headers: [{ key: 'Access-Control-Allow-Origin', value: '*' }, { key: 'Cache-Control', value: 'public, max-age=300' }, { key: 'X-Content-Type-Options', value: 'nosniff' }] },
      // The 3D characters. Their address changes with every new edition (src/lib/app/characters.ts).
      { source: '/characters/:path*', headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }] },
      // Private areas are never indexed.
      { source: '/studio/:path*', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }] },
      { source: '/app/:path*', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }] },
      // The phone app updates through this file, so it is asked for again every time.
      { source: '/app-sw.js', headers: [{ key: 'Cache-Control', value: 'no-cache' }] },
      ...['/viewing/:path*', '/share/:path*', '/verify/:path*'].map((source) => ({ source, headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }] })),
    ];
  },
};

export default nextConfig;
