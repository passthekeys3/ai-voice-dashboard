import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { createFakeSupabase } from '@/lib/dnc/testing/fake-supabase';

let user: { agency: { id: string }; client?: { id: string }; isClient?: boolean };
let row: unknown;
let agentClient: string;

vi.mock('@/lib/auth', () => ({
    getCurrentUser: async () => user,
    isClientUser: () => !!user.isClient,
}));
vi.mock('@/lib/supabase/server', () => ({
    createServiceClient: () => ({}),
    createClient: async () => createFakeSupabase((table) => (
        table === 'calls' ? { data: row } : { data: { name: 'A', client_id: agentClient } }
    )).client,
}));
vi.mock('@/lib/providers/resolve-keys', () => ({
    resolveProviderApiKeys: async () => ({}),
    getProviderKey: () => 'key_test',
}));
vi.mock('@/lib/realtime/transcript-channel', () => ({ transcriptChannelName: (id: string) => `call:${id}:sig` }));

const { GET } = await import('./route');

async function get() {
    const res = await GET(new NextRequest('http://localhost/api/calls/call_1/live?provider=retell'), {
        params: Promise.resolve({ id: 'call_1' }),
    });
    return { status: res.status, body: await res.json() };
}

beforeEach(() => {
    user = { agency: { id: 'agency-1' } };
    agentClient = 'client-1';
    row = null;
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
        call_id: 'call_1', agent_id: 'ext', call_status: 'ongoing', start_timestamp: 1000,
    }))));
});

const dbRow = (agencyId: string) => ({
    external_id: 'call_1', status: 'in_progress', started_at: '2026-01-01T00:00:00Z', metadata: null,
    agents: { name: 'A', agency_id: agencyId, client_id: 'client-1' },
});

describe('GET /api/calls/[id]/live transcript channel', () => {
    it('is returned for a saved call of the user\'s agency', async () => {
        row = dbRow('agency-1');
        expect((await get()).body.data.transcript_channel).toBe('call:call_1:sig');
    });

    it('is returned before the call has a database row', async () => {
        expect((await get()).body.data.transcript_channel).toBe('call:call_1:sig');
    });

    it.each([['saved', true], ['not yet saved', false]])('is withheld from another client\'s user (%s)', async (_n, saved) => {
        user = { agency: { id: 'agency-1' }, isClient: true, client: { id: 'client-2' } };
        row = saved ? dbRow('agency-1') : null;
        const { status, body } = await get();
        expect(status).toBe(404);
        expect(JSON.stringify(body)).not.toContain('sig');
    });

    it('is withheld from another agency', async () => {
        row = dbRow('agency-2');
        expect((await get()).status).toBe(404);
    });
});
