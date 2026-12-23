import type { NextConfig } from 'next';
// v11 moved build-time config helpers to the /config entry point
import { withSentryConfig } from '@sentry/nextjs/config';

/** Vapi test calls run on Daily, which needs its fallback domains too: docs.daily.co, "Setting up your CSP" */
const VAPI_CALL_HOSTS = ['https', 'wss'].flatMap((scheme) =>
    ['daily.co', 'dailywebrtc.com', 'dailywebrtc.net'].map((domain) => `${scheme}://*.${domain}`),
).concat('https://prod-ks.pluot.blue').join(' ');

const securityHeaders = [
    { key: 'X-Frame-Options', value: 'DENY' },
    { key: 'X-Content-Type-Options', value: 'nosniff' },
    { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
    { key: 'X-DNS-Prefetch-Control', value: 'on' },
    { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' },
    { key: 'Permissions-Policy', value: 'camera=(), microphone=(self), geolocation=()' },
    {
        key: 'Content-Security-Policy',
        value: [
            "default-src 'self'",
            // blob: is for the noise cancellation in Vapi calls
            "script-src 'self' 'unsafe-inline' 'unsafe-eval' blob: https://js.stripe.com https://va.vercel-scripts.com",
            "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
            "font-src 'self' https://fonts.gstatic.com",
            "img-src 'self' data: blob: https:",
            `connect-src 'self' ${VAPI_CALL_HOSTS} https://*.supabase.co wss://*.supabase.co https://api.stripe.com https://api.retellai.com https://api.vapi.ai https://api.bland.ai https://api.elevenlabs.io https://api.anthropic.com https://*.ingest.us.sentry.io https://*.sentry.io https://va.vercel-scripts.com https://vitals.vercel-analytics.com`,
            "frame-src 'self' https://js.stripe.com https://hooks.stripe.com",
            "media-src 'self' https: blob:",
            "worker-src 'self' blob:",
            "object-src 'none'",
            "base-uri 'self'",
        ].join('; '),
    },
];

const nextConfig: NextConfig = {
    // Our root metadata reads the host, so Next would stream <title>, the description and the canonical
    // link into <body> for every visitor not on its own bot list. Googlebot and the AI crawlers aren't
    // on it, and those that don't run JavaScript would miss the tags. Matching everyone keeps them in <head>.
    htmlLimitedBots: /.*/,
    turbopack: {
        root: __dirname,
    },
    async headers() {
        return [
            {
                source: '/(.*)',
                headers: securityHeaders,
            },
            {
                // Widget must be embeddable in iframes on third-party sites
                // CSP frame-ancestors * below handles iframe embedding (X-Frame-Options omitted — ALLOWALL is not a valid value)
                source: '/widget/:path*',
                headers: [
                    { key: 'X-Content-Type-Options', value: 'nosniff' },
                    {
                        key: 'Content-Security-Policy',
                        value: [
                            "default-src 'self'",
                            "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
                            "style-src 'self' 'unsafe-inline'",
                            "img-src 'self' data: https:",
                            "connect-src 'self' https://*.supabase.co wss://*.supabase.co https://api.retellai.com https://api.vapi.ai https://api.bland.ai https://api.elevenlabs.io",
                            "media-src 'self' https: blob:",
                            "object-src 'none'",
                            "base-uri 'self'",
                            "frame-ancestors *",
                        ].join('; '),
                    },
                ],
            },
            {
                // Widget session API — called cross-origin from embedded widget on customer sites
                source: '/api/widget/:path*',
                headers: [
                    { key: 'Access-Control-Allow-Origin', value: '*' },
                    { key: 'Access-Control-Allow-Methods', value: 'POST, OPTIONS' },
                    { key: 'Access-Control-Allow-Headers', value: 'Content-Type' },
                ],
            },
            {
                // External trigger API — called from Make.com, Zapier, n8n, etc.
                source: '/api/trigger-call',
                headers: [
                    { key: 'Access-Control-Allow-Origin', value: '*' },
                    { key: 'Access-Control-Allow-Methods', value: 'POST, OPTIONS' },
                    { key: 'Access-Control-Allow-Headers', value: 'Content-Type, Authorization' },
                ],
            },
        ];
    },
};

export default withSentryConfig(nextConfig, {
    // Suppress Sentry CLI output during build
    silent: true,
    // Delete source maps after upload so they're not exposed to the client
    sourcemaps: {
        deleteSourcemapsAfterUpload: true,
    },
});
