import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { createFakeSupabase, type RecordedOp } from '@/lib/dnc/testing/fake-supabase';

const AGENCY_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const AGENT_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const CALL_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

let fake: ReturnType<typeof createFakeSupabase>;
let dnc: { data?: unknown; error?: unknown };

vi.mock('@/lib/supabase/server', () => ({ createClient: async () => fake.client }));
vi.mock('@/lib/auth', () => ({
    getCurrentUser: async () => ({
        id: 'user-1',
        profile: { role: 'agency_admin' },
        agency: { id: AGENCY_ID, calling_window: null, integrations: {} },
    }),
    isAgencyAdmin: () => true,
}));

function respond(table: string, ops: RecordedOp[]) {
    if (table === 'do_not_call_numbers') return dnc;
    if (table === 'agents') return { data: { id: AGENT_ID } };
    if (table === 'scheduled_calls') {
        if (ops.some((o) => o.method === 'insert')) return { data: { id: CALL_ID } };
        if (ops.some((o) => o.method === 'update')) return { data: { id: CALL_ID } };
        return { data: { status: 'pending' } };
    }
    return {};
}

function post(body: unknown) {
    return new NextRequest('http://localhost/api/scheduled-calls', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
    });
}
function patch(body: unknown) {
    return new NextRequest(`http://localhost/api/scheduled-calls/${CALL_ID}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
    });
}
const validPost = () => ({
    agent_id: AGENT_ID,
    to_number: '(415) 555-0100',
    scheduled_at: new Date(Date.now() + 3_600_000).toISOString(),
});

beforeEach(() => {
    dnc = { data: [] };
    fake = createFakeSupabase(respond);
    vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('POST /api/scheduled-calls do-not-call', () => {
    it('schedules a number that is not listed', async () => {
        const { POST } = await import('./route');
        const res = await POST(post(validPost()));
        expect(res.status).toBe(201);
        expect(fake.on('scheduled_calls', 'insert')).toHaveLength(1);
    });

    it('returns 409 with the message for a listed number, and schedules nothing', async () => {
        dnc = { data: [{ phone: '+14155550100' }] };
        const { POST } = await import('./route');
        const res = await POST(post(validPost()));
        expect(res.status).toBe(409);
        expect((await res.json()).error).toBe('This number is on your do-not-call list.');
        expect(fake.on('scheduled_calls', 'insert')).toHaveLength(0);
        expect(fake.on('do_not_call_numbers')[0].ops.find((o) => o.method === 'eq')!.args).toEqual(['agency_id', AGENCY_ID]);
    });

    it('returns 503 and schedules nothing when the lookup fails', async () => {
        dnc = { error: { code: '57014' } };
        const { POST } = await import('./route');
        const res = await POST(post(validPost()));
        expect(res.status).toBe(503);
        expect(fake.on('scheduled_calls', 'insert')).toHaveLength(0);
    });
});

describe('PATCH /api/scheduled-calls/[id] do-not-call', () => {
    const ctx = { params: Promise.resolve({ id: CALL_ID }) };

    it('lets a changed number through when it is not listed', async () => {
        const { PATCH } = await import('./[id]/route');
        const res = await PATCH(patch({ to_number: '+14155550199' }), ctx);
        expect(res.status).toBe(200);
        expect(fake.on('scheduled_calls', 'update')).toHaveLength(1);
    });

    it('returns 409 and changes nothing when the new number is listed', async () => {
        dnc = { data: [{ phone: '+14155550199' }] };
        const { PATCH } = await import('./[id]/route');
        const res = await PATCH(patch({ to_number: '+14155550199' }), ctx);
        expect(res.status).toBe(409);
        expect((await res.json()).error).toBe('This number is on your do-not-call list.');
        expect(fake.on('scheduled_calls', 'update')).toHaveLength(0);
    });

    it('returns 503 and changes nothing when the lookup fails', async () => {
        dnc = { error: { code: '57014' } };
        const { PATCH } = await import('./[id]/route');
        const res = await PATCH(patch({ to_number: '+14155550199' }), ctx);
        expect(res.status).toBe(503);
        expect(fake.on('scheduled_calls', 'update')).toHaveLength(0);
    });

    it('does not look the list up when the number is not being changed', async () => {
        const { PATCH } = await import('./[id]/route');
        const res = await PATCH(patch({ notes: 'hello' }), ctx);
        expect(res.status).toBe(200);
        expect(fake.on('do_not_call_numbers')).toHaveLength(0);
    });
});
