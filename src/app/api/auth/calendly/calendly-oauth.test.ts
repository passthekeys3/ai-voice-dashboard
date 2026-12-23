import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { beforeEach, expect, it, vi } from 'vitest';
import { fakeSupabase, type Tables } from '@/lib/mcp/fake-supabase';

vi.hoisted(() => {
    process.env.CALENDLY_CLIENT_ID = 'app-id';
    process.env.CALENDLY_CLIENT_SECRET = 'app-secret';
    process.env.CALENDLY_REDIRECT_URI = 'http://localhost/api/auth/calendly/callback';
});

let tables: Tables;
vi.mock('@/lib/auth', () => ({ getCurrentUser: async () => ({ id: 'u', agency: { id: 'agency-1' } }), isAgencyAdmin: () => true }));
vi.mock('@/lib/supabase/server', () => ({ createServiceClient: () => fakeSupabase(tables) }));
vi.mock('@/lib/billing/tiers', () => ({ checkFeatureAccess: () => null }));

import { GET as connect } from './route';
import { GET as callback } from './callback/route';

let tokenRequest: { headers: Headers; body: URLSearchParams } | null;

beforeEach(() => {
    tokenRequest = null;
    vi.spyOn(console, 'error').mockImplementation(() => {});
    tables = { agencies: [{ id: 'agency-1', integrations: {} }] };
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
        if (url.endsWith('/users/me')) return Response.json({ resource: { uri: 'user', current_organization: 'org' } });
        tokenRequest = { headers: new Headers(init.headers), body: init.body as URLSearchParams };
        return Response.json({ access_token: 'a', refresh_token: 'r', expires_in: 7200 });
    }));
});

const start = async () => {
    const res = await connect(new NextRequest('http://localhost/api/auth/calendly'));
    return { url: new URL(res.headers.get('location')!), cookie: res.cookies.get('calendly_code_verifier')! };
};
const finish = (state: string, verifier?: string) => callback(new NextRequest(
    `http://localhost/api/auth/calendly/callback?code=c&state=${encodeURIComponent(state)}`,
    verifier ? { headers: { cookie: `calendly_code_verifier=${verifier}` } } : undefined,
));

it('sends a PKCE challenge and proves it when exchanging the code', async () => {
    const { url, cookie } = await start();
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(cookie.httpOnly).toBe(true);

    const res = await finish(url.searchParams.get('state')!, cookie.value);
    expect(res.headers.get('location')).toContain('calendly=connected');
    const sent = tokenRequest!.body.get('code_verifier')!;
    expect(crypto.createHash('sha256').update(sent).digest('base64url')).toBe(url.searchParams.get('code_challenge'));
    expect(tokenRequest!.headers.get('Authorization')).toBe(`Basic ${Buffer.from('app-id:app-secret').toString('base64')}`);
    expect(tokenRequest!.body.has('client_secret')).toBe(false);
});

it('asks for a fresh start when the verifier is missing', async () => {
    const { url } = await start();
    const res = await finish(url.searchParams.get('state')!);
    expect(res.headers.get('location')).toContain('OAuth+session+expired');
    expect(tokenRequest).toBeNull();
});
