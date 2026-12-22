import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';
import { createFakeSupabase, type RecordedOp } from '@/lib/dnc/testing/fake-supabase';

const AGENCY_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const AGENT_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

let fake: ReturnType<typeof createFakeSupabase>;
let dnc: { data?: unknown; error?: unknown };
const fetchMock = vi.fn();

vi.mock('@/lib/supabase/server', () => ({ createServiceClient: () => fake.client }));
vi.mock('@/lib/auth', () => ({
    getCurrentUser: async () => ({ id: 'user-1', profile: { role: 'agency_admin' }, agency: { id: AGENCY_ID } }),
    isAgencyAdmin: () => true,
}));
vi.mock('@/lib/shared-rate-limit', () => ({ checkSharedRateLimit: async () => ({ allowed: true, resetTime: 0 }) }));
vi.mock('@/lib/providers/resolve-keys', () => ({
    resolveProviderApiKeys: async () => ({}),
    getProviderKey: () => 'bland-key',
}));

function respond(table: string, _ops: RecordedOp[]) {
    if (table === 'do_not_call_numbers') return dnc;
    if (table === 'agents') return { data: { external_id: 'pathway-1', provider: 'bland', agency_id: AGENCY_ID, client_id: null, config: {} } };
    return {};
}

function call(phone: string) {
    return new NextRequest(`http://localhost/api/agents/${AGENT_ID}/webcall`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone_number: phone }),
    });
}
const ctx = { params: Promise.resolve({ id: AGENT_ID }) };

beforeEach(() => {
    dnc = { data: [] };
    fake = createFakeSupabase(respond);
    fetchMock.mockReset();
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ call_id: 'b-1', status: 'queued' }) });
    vi.stubGlobal('fetch', fetchMock);
    vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => { vi.unstubAllGlobals(); });

describe('POST /api/agents/[id]/webcall (Bland) do-not-call', () => {
    it('places the test call for a number that is not listed', async () => {
        const { POST } = await import('./route');
        const res = await POST(call('+14155550100'), ctx);
        expect(res.status).toBe(200);
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('returns 409 and does NOT call Bland for a listed number', async () => {
        dnc = { data: [{ phone: '+14155550100' }] };
        const { POST } = await import('./route');
        const res = await POST(call('(415) 555-0100'), ctx);
        expect(res.status).toBe(409);
        expect((await res.json()).error).toBe('This number is on your do-not-call list.');
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('returns 503 and does NOT call Bland when the lookup fails', async () => {
        dnc = { error: { code: '57014' } };
        const { POST } = await import('./route');
        const res = await POST(call('+14155550100'), ctx);
        expect(res.status).toBe(503);
        expect(fetchMock).not.toHaveBeenCalled();
    });
});
