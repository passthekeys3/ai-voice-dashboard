import { describe, it, expect, vi } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';

vi.mock('@/lib/supabase/middleware', () => ({
    // No signed-in user, like an external webhook caller
    updateSession: async () => ({ supabaseResponse: NextResponse.next(), user: null }),
}));
vi.mock('@/lib/rate-limit', () => ({
    RATE_LIMITS: { webhook: {}, auth: {}, api: {} },
    getRateLimitKey: (ip: string, path: string) => `${ip}:${path}`,
    checkRateLimit: () => ({ allowed: true, resetTime: 0 }),
}));

import { proxy } from './proxy';

async function status(path: string, method = 'POST') {
    const res = await proxy(new NextRequest(`https://buildvoiceai.com${path}`, { method }));
    return { status: res.status, body: res.headers.get('x-middleware-next') };
}

describe('proxy: routes that external services call without a session', () => {
    it.each([
        '/api/webhooks/retell',
        '/api/webhooks/vapi',
        '/api/webhooks/stripe',
        '/api/ghl/platform-webhook',
        '/api/ghl/trigger-call',
        '/api/hubspot/webhook',
        '/api/hubspot/trigger-call',
        '/api/trigger-call',
        '/api/cron/sync-all',
        '/api/health',
        '/api/auth/resend-verification',
    ])('lets %s through to its own auth', async (path) => {
        const res = await status(path);
        expect(res.status).not.toBe(401);
        expect(res.body).toBe('1'); // NextResponse.next(): handed on to the route handler
    });

    it.each(['/api/mcp', '/.well-known/oauth-protected-resource/api/mcp', '/oauth/consent?authorization_id=abc'])('lets %s do its own sign-in', async (path) => {
        expect((await status(path, 'GET')).body).toBe('1');
    });

    it.each(['/api/kpis', '/api/clients', '/api/settings', '/api/assistants/consent'])('still blocks %s without a session', async (path) => {
        expect((await status(path, 'GET')).status).toBe(401);
    });
});

describe('proxy: our own site on each address', () => {
    const go = (url: string) => {
        const { host } = new URL(url);
        return proxy(new NextRequest(url, { headers: { host } }));
    };

    it('keeps our public site and signup off an agency\'s domain', async () => {
        for (const path of ['/blog', '/compare/vapify', '/signup']) {
            expect((await go(`https://voice.agency.com${path}`)).headers.get('location')).toBe('https://voice.agency.com/');
        }
        expect(await (await go('https://voice.agency.com/robots.txt')).text()).toBe('User-agent: *\nDisallow: /\n');
        expect((await go('https://voice.agency.com/llms.txt')).status).toBe(404);
    });

    it('still signs clients in there', async () => {
        expect((await go('https://voice.agency.com/')).headers.get('location')).toContain('https://voice.agency.com/login');
        expect((await go('https://voice.agency.com/login')).headers.get('x-middleware-next')).toBe('1');
        expect((await go('https://voice.agency.com/api/webhooks/retell')).headers.get('x-middleware-next')).toBe('1');
    });

    it('serves our own site as before', async () => {
        for (const path of ['/blog', '/signup', '/robots.txt', '/complete-signup']) {
            expect((await go(`https://buildvoiceai.com${path}`)).headers.get('x-middleware-next')).toBe('1');
        }
        expect((await go('https://app.buildvoiceai.com/blog')).headers.get('location')).toBe('https://buildvoiceai.com/blog');
    });
});
