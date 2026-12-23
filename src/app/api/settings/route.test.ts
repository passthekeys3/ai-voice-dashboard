import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

/**
 * Uses the real Supabase clients and looks at what goes over the network. The agencies table can
 * only be written with the service key, and a client that also reads cookies sends the signed-in
 * user's session instead, so every save was refused.
 */
const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
const userToken = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: 'user-1', role: 'authenticated', exp: 9999999999 })}.c2ln`;
const session = { access_token: userToken, refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: 9999999999, user: { id: 'user-1' } };

const state = vi.hoisted(() => ({ role: 'agency_admin' }));
vi.mock('next/headers', () => ({
    cookies: async () => ({
        get: () => undefined,
        getAll: () => [{ name: 'sb-project-auth-token', value: `base64-${b64(session)}` }],
        set: () => {},
    }),
}));
vi.mock('@/lib/auth', () => ({
    getCurrentUser: async () => ({ id: 'user-1', profile: { role: state.role }, agency: { id: 'agency-1' } }),
    isAgencyAdmin: (user: { profile: { role: string } }) => user.profile.role.startsWith('agency_'),
}));
vi.mock('@/lib/providers/retell-pool', () => ({ getPoolKey: async () => null }));

const requests: { method: string; url: URL; auth: string | null; body: Record<string, unknown> }[] = [];

beforeEach(() => {
    state.role = 'agency_admin';
    requests.length = 0;
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://project.supabase.co');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'anon-key');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'service-key');
    vi.stubEnv('ENCRYPTION_KEY', '0'.repeat(64));
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const auth = new Headers(init?.headers).get('Authorization');
        requests.push({ method: init?.method ?? 'GET', url: new URL(String(input)), auth, body: JSON.parse(String(init?.body ?? '{}')) });
        // The same answer the database gives a signed-in user
        if (auth !== 'Bearer service-key') return Response.json({ code: '42501', message: 'permission denied for table agencies' }, { status: 403 });
        return new Response(null, { status: 204 });
    }));
});
afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
});

async function save(body: Record<string, unknown>) {
    const { PATCH } = await import('./route');
    return PATCH(new NextRequest('https://app.test/api/settings', { method: 'PATCH', body: JSON.stringify(body) }));
}

describe('saving agency settings', () => {
    it('saves an API key to the signed-in user\'s own agency, encrypted', async () => {
        const key = '11111111-2222-4333-8444-555555555555';
        const response = await save({ vapi_api_key: key });
        expect(response.status).toBe(200);
        expect(requests).toHaveLength(1);
        expect(requests[0]).toMatchObject({ method: 'PATCH', auth: 'Bearer service-key' });
        expect(requests[0].url.pathname).toBe('/rest/v1/agencies');
        expect(requests[0].url.searchParams.get('id')).toBe('eq.agency-1');
        expect(requests[0].body.vapi_api_key).toBeTruthy();
        expect(JSON.stringify(requests[0].body)).not.toContain(key);
    });

    it('saves names and calling hours too', async () => {
        expect((await save({ name: 'New name', calling_window: { enabled: false, start_hour: 9, end_hour: 20, days_of_week: [1] } })).status).toBe(200);
    });

    it('refuses client logins before touching the database', async () => {
        state.role = 'client_admin';
        expect((await save({ name: 'x' })).status).toBe(401);
        expect(requests).toHaveLength(0);
    });
});

describe('saving calling hours', () => {
    const hours = { enabled: true, start_hour: 9, end_hour: 20, days_of_week: [1, 2, 3, 4, 5] };

    it('saves them, and nothing else that was sent along', async () => {
        expect((await save({ calling_window: { ...hours, other: 1 } })).status).toBe(200);
        expect(requests[0].body.calling_window).toEqual(hours);
    });

    it('refuses hours that could never allow a call', async () => {
        const response = await save({ calling_window: { ...hours, days_of_week: [] } });
        expect(response.status).toBe(400);
        expect(await response.json()).toEqual({ error: 'Pick at least one day' });
        expect(requests).toHaveLength(0);
    });
});
