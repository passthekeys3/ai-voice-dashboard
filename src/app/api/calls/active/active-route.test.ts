import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

let user: Record<string, unknown>;
const store = new Map<string, string>();
const AGENTS = [
    { id: '1', name: 'One', external_id: 'agent_c1', client_id: 'c1', provider: 'retell' },
    { id: '2', name: 'Two', external_id: 'agent_c2', client_id: 'c2', provider: 'retell' },
];

vi.mock('@/lib/auth', () => ({
    getCurrentUser: async () => user,
    isAgencyAdmin: (u: { profile: { role: string } }) => u.profile.role.startsWith('agency_'),
}));
vi.mock('@/lib/redis', () => ({
    getRedisClient: async () => ({
        get: async (k: string) => store.get(k) ?? null,
        set: async (k: string, v: string) => { store.set(k, v); },
    }),
}));
vi.mock('@/lib/supabase/server', () => ({
    createServiceClient: () => ({
        from: (table: string) => {
            let rows = AGENTS;
            const q = {
                select: () => q,
                eq: (col: string, val: string) => { if (col === 'client_id') rows = rows.filter(a => a.client_id === val); return q; },
                single: async () => ({ data: { retell_api_key: 'test-key' } }),
                then: (resolve: (v: unknown) => void) => resolve({ data: table === 'agents' ? rows : null }),
            };
            return q;
        },
    }),
}));

vi.mock('@/lib/providers/retell', () => ({
    // Like Retell, returns ongoing calls only for the agents asked about
    listRetellCalls: async (_key: string, params: { filter_criteria: { agent_id: string[] } }) =>
        params.filter_criteria.agent_id.map(call),
}));

const call = (agent: string) => ({ call_id: `call_${agent}`, agent_id: agent, call_status: 'ongoing', start_timestamp: Date.now() });

async function get() {
    const { GET } = await import('./route');
    const res = await GET(new NextRequest('https://app.test/api/calls/active'));
    return ((await res.json()).data as { agent_id: string }[]).map(c => c.agent_id).sort();
}

const staff = { agency: { id: 'a' }, profile: { role: 'agency_admin' } };
const clientLogin = { agency: { id: 'a' }, profile: { role: 'client_admin' }, client: { id: 'c1' } };

describe('GET /api/calls/active', () => {
    beforeEach(() => store.clear());

    it('shows a client login only its own calls, and still caches the full list for the agency', async () => {
        user = clientLogin;
        expect(await get()).toEqual(['agent_c1']);
        user = staff;
        expect(await get()).toEqual(['agent_c1', 'agent_c2']);
    });

    it('filters a cached list for a client login', async () => {
        user = staff;
        await get();
        user = clientLogin;
        expect(await get()).toEqual(['agent_c1']);
    });

    it('shows nothing to a client login with no client, cached or not', async () => {
        user = { ...clientLogin, client: undefined };
        expect(await get()).toEqual([]);
        user = staff;
        await get();
        user = { ...clientLogin, client: undefined };
        expect(await get()).toEqual([]);
    });
});
