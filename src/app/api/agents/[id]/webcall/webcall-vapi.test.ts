import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { fakeSupabase, type Tables } from '@/lib/mcp/fake-supabase';

const AGENT = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
let tables: Tables;

vi.mock('@/lib/supabase/server', () => ({ createServiceClient: () => fakeSupabase(tables) }));
vi.mock('@/lib/auth', () => ({
    getCurrentUser: async () => ({ id: 'user-1', profile: { role: 'agency_admin' }, agency: { id: 'agency-1' } }),
    isAgencyAdmin: () => true,
}));
vi.mock('@/lib/shared-rate-limit', () => ({ checkSharedRateLimit: async () => ({ allowed: true, resetTime: 0 }) }));
vi.mock('@/lib/providers/retell-pool', () => ({ getPoolKey: async () => null, ensureWorkspace: async () => ({ assigned: false }) }));

async function testCall() {
    const { POST } = await import('./route');
    const response = await POST(
        new NextRequest(`http://localhost/api/agents/${AGENT}/webcall`, { method: 'POST' }),
        { params: Promise.resolve({ id: AGENT }) },
    );
    return { status: response.status, body: await response.json() };
}

beforeEach(() => {
    vi.stubEnv('PLATFORM_VAPI_API_KEY', '');
    tables = {
        agencies: [{ id: 'agency-1', plan_type: 'self_service', vapi_api_key: 'agency-private', vapi_public_key: 'agency-public' }],
        clients: [{ id: 'client-1', agency_id: 'agency-1', vapi_api_key: null, vapi_public_key: null }],
        agents: [{ id: AGENT, agency_id: 'agency-1', client_id: 'client-1', provider: 'vapi', external_id: 'assistant-1', config: {} }],
    };
});
afterEach(() => vi.unstubAllEnvs());

describe('Vapi browser test calls', () => {
    it('use the agency\'s public key when the client has no Vapi account', async () => {
        expect((await testCall()).body.data).toEqual({ provider: 'vapi', vapi_public_key: 'agency-public', assistant_id: 'assistant-1' });
    });

    it('use the client\'s public key when the client has its own account', async () => {
        Object.assign(tables.clients[0], { vapi_api_key: 'client-private', vapi_public_key: 'client-public' });
        expect((await testCall()).body.data.vapi_public_key).toBe('client-public');
    });

    it('never mix the client\'s account with the agency\'s public key', async () => {
        tables.clients[0].vapi_api_key = 'client-private';
        const { status, body } = await testCall();
        expect(status).toBe(400);
        expect(body.error).toContain('client\'s page');
        expect(JSON.stringify(body)).not.toContain('agency-public');
    });

    it('keep using the agency\'s account when a client only has a public key', async () => {
        tables.clients[0].vapi_public_key = 'client-public';
        expect((await testCall()).body.data.vapi_public_key).toBe('agency-public');
    });

    it('say where to add the agency\'s public key when it is missing', async () => {
        tables.agencies[0].vapi_public_key = null;
        const { status, body } = await testCall();
        expect(status).toBe(400);
        expect(body.error).toContain('Settings');
    });
});
