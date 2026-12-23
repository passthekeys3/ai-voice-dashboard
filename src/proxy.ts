import { type NextRequest, NextResponse } from 'next/server';
import { updateSession } from '@/lib/supabase/middleware';
import { checkRateLimit, getRateLimitKey, RATE_LIMITS } from '@/lib/rate-limit';
import { hideOnAgencyDomain, mainSiteUrl } from '@/lib/main-site-url';

// Routes that don't require authentication
const publicRoutes = [
    '/login', '/signup', '/callback', '/confirm', '/forgot-password', '/reset-password', '/complete-signup',
    '/confirm-email-change',      // Finish or stop a login email change (signed link from an email)
    '/api/webhooks', '/api/auth', '/api/cron', '/api/health',
    '/api/ghl/trigger-call',
    '/api/ghl/platform-webhook',   // HighLevel events (own Ed25519 signature check)
    '/api/hubspot/trigger-call',
    '/api/hubspot/webhook',        // HubSpot events (own signature check)
    '/api/trigger-call',
    '/report-unsubscribe',        // Report unsubscribe page (signed link from an email)
    '/api/reports/unsubscribe',   // Report unsubscribe endpoint (signed link; also one-click POSTs from mail apps)
    '/widget',        // Widget page (iframe content)
    '/api/widget',    // Widget session API
    '/landing',       // Public marketing landing page
    '/api/landing',   // Public agent preview API
    '/blog',          // Public blog
    '/sitemap',       // Sitemaps (root + sub-sitemaps)
    '/robots.txt',    // Robots
    '/privacy',       // Public legal pages
    '/terms',
    '/solutions',     // Public industry solution pages
    '/compare',       // Public comparison pages
    '/ai-info',       // Facts page for AI assistants
    '/help',          // Public help pages
    '/apple-icon',    // Auto-generated images (apple icon, OG, logo)
    '/opengraph-image',
    '/logo',
    '/manifest',      // PWA manifest
    '/llms.txt',      // AI-friendly content
    '/llms-full.txt', // AI-friendly full reference
    '/oauth/consent', // Approve an AI assistant (does its own sign-in redirect, which keeps the request ID)
    '/api/mcp',       // AI assistants (own bearer-token check)
    '/.well-known/oauth-protected-resource', // Tells AI assistants where to sign in
];

// Platform domains that should NOT be treated as custom domains
const PLATFORM_DOMAINS = [
    'localhost',
    '127.0.0.1',
    'buildvoiceai.com',
    'vercel.app',
];

// Check if a domain is a platform domain (not a custom domain)
function isPlatformDomain(hostname: string): boolean {
    const domain = hostname.toLowerCase().split(':')[0]; // Remove port if present
    return PLATFORM_DOMAINS.some(pd =>
        domain === pd || domain.endsWith(`.${pd}`)
    );
}

// Extract subdomain from hostname
function getSubdomain(hostname: string): string | null {
    const domain = hostname.split(':')[0]; // Remove port
    const parts = domain.split('.');

    // Need at least 3 parts for a subdomain (sub.domain.tld)
    if (parts.length < 3) return null;

    // For localhost or IP, no subdomain
    if (domain.includes('localhost') || /^\d+\.\d+\.\d+\.\d+$/.test(domain)) {
        return null;
    }

    // Return the first part as subdomain
    return parts[0];
}

export async function proxy(request: NextRequest) {
    const { pathname } = request.nextUrl;
    const hostname = request.headers.get('host') || 'localhost';

    // Links pasted with a trailing backslash (/terms\) make Next.js throw a 500 trying to
    // load a page module with that literal name. Redirect to the cleaned path instead.
    if (/%5c|\\/i.test(pathname)) {
        const cleaned = pathname.replace(/(%5c|\\)+/gi, '').replace(/\/{2,}/g, '/') || '/';
        const url = request.nextUrl.clone();
        url.pathname = cleaned;
        return NextResponse.redirect(url, 308);
    }

    // app. and www. serve this same app, so search engines saw a second copy of every
    // public page. Send those to the main address; everything else keeps working there.
    const isRead = request.method === 'GET' || request.method === 'HEAD';
    const publicPageUrl = isRead ? mainSiteUrl(hostname, pathname, request.nextUrl.search) : null;
    if (publicPageUrl && pathname !== '/') {
        return NextResponse.redirect(publicPageUrl, 308);
    }

    // An agency's clients should never land on our own site or signup from the agency's domain
    const hidden = isPlatformDomain(hostname) ? null : hideOnAgencyDomain(pathname);
    if (hidden) {
        if ('redirect' in hidden) return NextResponse.redirect(new URL(hidden.redirect, request.url), 307);
        if ('robots' in hidden) {
            return new NextResponse('User-agent: *\nDisallow: /\n', { headers: { 'Content-Type': 'text/plain' } });
        }
        return new NextResponse('Not found', { status: 404 });
    }

    // Get client IP for rate limiting
    const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
        request.headers.get('x-real-ip') ||
        'unknown';

    // Apply rate limiting to API routes
    if (pathname.startsWith('/api/')) {
        // Use appropriate limit per endpoint category
        const rateLimitConfig = pathname.startsWith('/api/webhooks')
            ? RATE_LIMITS.webhook
            : pathname === '/api/mcp'
            ? RATE_LIMITS.mcp
            : pathname.startsWith('/api/auth')
            ? RATE_LIMITS.auth
            : RATE_LIMITS.api;

        const key = getRateLimitKey(ip, pathname.split('/').slice(0, 4).join('/'));
        const result = checkRateLimit(key, rateLimitConfig);

        if (!result.allowed) {
            return NextResponse.json(
                { error: 'Too many requests' },
                {
                    status: 429,
                    headers: {
                        'X-RateLimit-Remaining': '0',
                        'X-RateLimit-Reset': result.resetTime.toString(),
                        'Retry-After': Math.ceil((result.resetTime - Date.now()) / 1000).toString(),
                    },
                }
            );
        }
    }

    // Determine domain context for white-labeling
    // This sets headers that downstream code can use to identify the agency
    const requestHeaders = new Headers(request.headers);

    if (!isPlatformDomain(hostname)) {
        // This is a custom domain - set header for downstream lookup
        requestHeaders.set('x-custom-domain', hostname.toLowerCase().split(':')[0]);
    } else {
        // Check for subdomain-based agency routing
        const subdomain = getSubdomain(hostname);
        if (subdomain) {
            requestHeaders.set('x-agency-slug', subdomain.toLowerCase());
        }
    }

    // Rewrite root path to landing page for unauthenticated visitors on platform domains
    if (pathname === '/') {
        const { supabaseResponse, user } = await updateSession(request);

        // The homepage moves only for signed-out visitors: signed in, / is the dashboard.
        // Temporary, so a browser doesn't remember it and skip the dashboard after sign-in.
        if (!user && publicPageUrl) {
            return NextResponse.redirect(publicPageUrl, 307);
        }

        if (!user && isPlatformDomain(hostname)) {
            // Rewrite to landing page (URL stays as /)
            const url = request.nextUrl.clone();
            url.pathname = '/landing';

            const response = NextResponse.rewrite(url, {
                request: { headers: requestHeaders },
            });

            supabaseResponse.cookies.getAll().forEach(cookie => {
                response.cookies.set(cookie.name, cookie.value, cookie);
            });

            return response;
        }

        // Authenticated user on / — fall through to dashboard handling below
        // Pass along the already-fetched session to avoid double updateSession call
        if (user) {
            const response = NextResponse.next({
                request: { headers: requestHeaders },
            });

            supabaseResponse.cookies.getAll().forEach(cookie => {
                response.cookies.set(cookie.name, cookie.value, cookie);
            });

            return response;
        }

        // Unauthenticated on custom domain — fall through to redirect to /login below
    }

    // Allow public routes
    if (publicRoutes.some((route) => pathname.startsWith(route))) {
        const { supabaseResponse } = await updateSession(request);

        // Merge our custom headers with the Supabase response
        const response = NextResponse.next({
            request: {
                headers: requestHeaders,
            },
        });

        // Copy cookies from supabase response
        supabaseResponse.cookies.getAll().forEach(cookie => {
            response.cookies.set(cookie.name, cookie.value, cookie);
        });

        return response;
    }

    // Refresh session and check auth
    const { supabaseResponse, user } = await updateSession(request);

    // Redirect to login if not authenticated
    if (!user && !pathname.startsWith('/login') && !pathname.startsWith('/signup')) {
        // For API routes, return JSON 401 instead of redirecting to HTML page
        if (pathname.startsWith('/api/')) {
            return NextResponse.json(
                { error: 'Unauthorized' },
                { status: 401 }
            );
        }

        const url = request.nextUrl.clone();
        url.pathname = '/login';
        url.searchParams.set('redirect', pathname);
        return NextResponse.redirect(url);
    }

    // Redirect authenticated users away from auth pages
    if (user && (pathname === '/login' || pathname === '/signup')) {
        const url = request.nextUrl.clone();
        const userRole = user.user_metadata?.role as string | undefined;
        url.pathname = ['client_admin', 'client_member'].includes(userRole || '') ? '/portal' : '/';
        return NextResponse.redirect(url);
    }

    // Role-based route protection (defense-in-depth — layout also enforces this)
    if (user) {
        const userRole = user.user_metadata?.role as string | undefined;
        const isClientRole = userRole && ['client_admin', 'client_member'].includes(userRole);

        if (isClientRole) {
            // Client users trying to access admin-only paths → redirect to portal
            const ADMIN_ONLY_PATHS = [
                '/clients', '/phone-numbers', '/live', '/scheduled-calls',
                '/insights', '/experiments', '/testing', '/settings',
                '/workflows', '/agent-builder', '/billing', '/admin',
            ];

            const isAdminPath = ADMIN_ONLY_PATHS.some(
                p => pathname === p || pathname.startsWith(`${p}/`)
            );

            if (isAdminPath) {
                const url = request.nextUrl.clone();
                url.pathname = '/portal';
                return NextResponse.redirect(url);
            }

            // Client users on non-portal, non-API paths → redirect to portal
            if (!pathname.startsWith('/portal') && !pathname.startsWith('/api/')) {
                const url = request.nextUrl.clone();
                url.pathname = '/portal';
                return NextResponse.redirect(url);
            }
        }
    }

    // Set pathname header for downstream use (e.g., subscription gating in layout)
    requestHeaders.set('x-pathname', pathname);

    // Create response with custom headers for white-label context
    const response = NextResponse.next({
        request: {
            headers: requestHeaders,
        },
    });

    // Copy cookies from supabase response
    supabaseResponse.cookies.getAll().forEach(cookie => {
        response.cookies.set(cookie.name, cookie.value, cookie);
    });

    return response;
}

export const config = {
    matcher: [
        /*
         * Match all request paths except:
         * - _next/static (static files)
         * - _next/image (image optimization files)
         * - favicon.ico (favicon file)
         * - public folder
         */
        '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
    ],
};
