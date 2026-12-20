import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { createFakeSupabase, type RecordedOp, type Result } from '@/lib/dnc/testing/fake-supabase';

const AGENCY_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const ROW_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';

let currentUser: unknown = null;
let fake: ReturnType<typeof createFakeSupabase>;
let result: (ops: RecordedOp[]) => Result;

vi.mock('@/lib/supabase/server', () => ({ createClient: async () => fake.client }));
vi.mock('@/lib/auth', () => ({
    getCurrentUser: async () => currentUser,
    isAgencyAdmin: (u: { profile: { role: string } }) => ['agency_admin', 'agency_member'].includes(u.profile.role),
}));

const admin = { id: 'user-1', profile: { role: 'agency_admin' }, agency: { id: AGENCY_ID } };

function req(method: string, path = '', body?: unknown) {
    return new NextRequest(`http://localhost/api/do-not-call${path}`, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
    });
}
const eqs = (method?: string) =>
    fake.on('do_not_call_numbers', method).flatMap((q) => q.ops.filter((o) => o.method === 'eq').map((o) => o.args));

beforeEach(() => {
    currentUser = admin;
    result = () => ({ data: [] });
    fake = createFakeSupabase((_t, ops) => result(ops));
    vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('auth', () => {
    it.each([
        ['GET', () => import('./route').then((m) => m.GET(req('GET')))],
        ['POST', () => import('./route').then((m) => m.POST(req('POST', '', { phone: '+14155550100' })))],
        ['DELETE', () => import('./[id]/route').then((m) => m.DELETE(req('DELETE', `/${ROW_ID}`), { params: Promise.resolve({ id: ROW_ID }) }))],
    ])('%s: 401 when signed out, 403 for client users, and never touches the table', async (_m, run) => {
        currentUser = null;
        expect((await run()).status).toBe(401);
        currentUser = { ...admin, profile: { role: 'client_admin' } };
        expect((await run()).status).toBe(403);
        expect(fake.on('do_not_call_numbers')).toHaveLength(0);
    });
});

describe('GET /api/do-not-call', () => {
    it('lists newest first, scoped to the signed-in agency, with a total', async () => {
        result = () => ({ data: [{ id: ROW_ID, phone: '+14155550100' }], count: 120 });
        const { GET } = await import('./route');
        const res = await GET(req('GET', '?page=2&page_size=25'));
        const json = await res.json();
        expect(json).toMatchObject({ total: 120, page: 2, page_size: 25 });
        expect(eqs()).toContainEqual(['agency_id', AGENCY_ID]);
        const ops = fake.on('do_not_call_numbers')[0].ops;
        expect(ops.find((o) => o.method === 'order')!.args).toEqual(['created_at', { ascending: false }]);
        expect(ops.find((o) => o.method === 'range')!.args).toEqual([25, 49]);
    });

    it('turns the search into digits only before it reaches the query', async () => {
        const { GET } = await import('./route');
        await GET(req('GET', `?q=${encodeURIComponent('(415) 555,%_or=1')}`));
        const like = fake.on('do_not_call_numbers')[0].ops.find((o) => o.method === 'like')!;
        expect(like.args).toEqual(['phone', '%415555 1'.replace(' ', '') + '%']);
    });

    it('caps the page size', async () => {
        const { GET } = await import('./route');
        const json = await (await GET(req('GET', '?page_size=100000'))).json();
        expect(json.page_size).toBe(100);
    });

    it('returns 500 when the query fails', async () => {
        result = () => ({ error: { code: 'x' } });
        const { GET } = await import('./route');
        expect((await GET(req('GET'))).status).toBe(500);
    });
});

describe('POST /api/do-not-call', () => {
    it('adds one number by hand with a reason', async () => {
        result = () => ({ data: [{ id: ROW_ID }] });
        const { POST } = await import('./route');
        const res = await POST(req('POST', '', { phone: '(415) 555-0100', reason: 'Asked by email' }));
        expect(res.status).toBe(201);
        expect((await res.json()).data).toEqual({ added: 1, already_listed: 0, invalid: 0 });
        const rows = fake.on('do_not_call_numbers', 'upsert')[0].ops.find((o) => o.method === 'upsert')!.args[0] as Record<string, unknown>[];
        expect(rows[0]).toMatchObject({ agency_id: AGENCY_ID, phone: '+14155550100', source: 'manual', reason: 'Asked by email', created_by: 'user-1' });
    });

    it('ignores any agency_id the caller sends', async () => {
        result = () => ({ data: [{ id: ROW_ID }] });
        const { POST } = await import('./route');
        await POST(req('POST', '', { phone: '+14155550100', agency_id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee' }));
        const rows = fake.on('do_not_call_numbers', 'upsert')[0].ops.find((o) => o.method === 'upsert')!.args[0] as Record<string, unknown>[];
        expect(rows[0].agency_id).toBe(AGENCY_ID);
    });

    it('reports added, already listed and invalid counts for a bulk import', async () => {
        result = () => ({ data: [{ id: '1' }] }); // only one row actually inserted
        const { POST } = await import('./route');
        const res = await POST(req('POST', '', { phones: ['+14155550100', '4155550101', 'nope', '+14155550100'] }));
        expect((await res.json()).data).toEqual({ added: 1, already_listed: 1, invalid: 1 });
        const rows = fake.on('do_not_call_numbers', 'upsert')[0].ops.find((o) => o.method === 'upsert')!.args[0] as Record<string, unknown>[];
        expect(rows.map((r) => [r.phone, r.source])).toEqual([['+14155550100', 'import'], ['+14155550101', 'import']]);
    });

    it.each([
        ['an invalid single number', { phone: 'nope' }],
        ['no phone at all', {}],
        ['an empty list', { phones: [] }],
        ['more than 10,000 numbers', { phones: Array.from({ length: 10_001 }, () => '+14155550100') }],
        ['a reason that is too long', { phone: '+14155550100', reason: 'x'.repeat(201) }],
    ])('rejects %s with 400 and writes nothing', async (_n, body) => {
        const { POST } = await import('./route');
        expect((await POST(req('POST', '', body))).status).toBe(400);
        expect(fake.on('do_not_call_numbers')).toHaveLength(0);
    });

    it('returns 500 when the write fails', async () => {
        result = () => ({ error: { code: 'x' } });
        const { POST } = await import('./route');
        expect((await POST(req('POST', '', { phone: '+14155550100' }))).status).toBe(500);
    });
});

describe('DELETE /api/do-not-call/[id]', () => {
    const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

    it('rejects a malformed id before touching the database', async () => {
        const { DELETE } = await import('./[id]/route');
        expect((await DELETE(req('DELETE', '/nope'), ctx('nope'))).status).toBe(400);
        expect(fake.on('do_not_call_numbers')).toHaveLength(0);
    });

    it('deletes only within the signed-in agency', async () => {
        result = () => ({ data: [{ id: ROW_ID }] });
        const { DELETE } = await import('./[id]/route');
        expect((await DELETE(req('DELETE', `/${ROW_ID}`), ctx(ROW_ID))).status).toBe(200);
        expect(eqs('delete')).toEqual([['id', ROW_ID], ['agency_id', AGENCY_ID]]);
    });

    it('returns 404 when nothing matched (another agency or already gone)', async () => {
        result = () => ({ data: [] });
        const { DELETE } = await import('./[id]/route');
        expect((await DELETE(req('DELETE', `/${ROW_ID}`), ctx(ROW_ID))).status).toBe(404);
    });
});
