import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const AGENCY_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const OTHER_AGENCY_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const CLIENT_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const KPI_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';

// ── Fakes ────────────────────────────────────────────────────────────────────

let currentUser: unknown = null;
let tierError: string | null = null;

/** Queue of results, consumed in order each time a query on that table is awaited. */
let queues: Record<string, { data?: unknown; error?: unknown; count?: number | null }[]> = {};
let calls: { table: string; ops: { method: string; args: unknown[] }[] }[] = [];

function makeChain(table: string) {
    const entry = { table, ops: [] as { method: string; args: unknown[] }[] };
    calls.push(entry);

    const resolve = () => {
        const next = queues[table]?.shift() ?? { data: null, error: null };
        return { data: next.data ?? null, error: next.error ?? null, count: next.count ?? null };
    };

    const chain: Record<string, unknown> = {};
    for (const method of [
        'select', 'insert', 'update', 'delete', 'eq', 'in', 'order', 'limit', 'single',
    ]) {
        chain[method] = (...args: unknown[]) => {
            entry.ops.push({ method, args });
            return chain;
        };
    }
    chain.then = (onFulfilled: (v: unknown) => unknown, onRejected?: (e: unknown) => unknown) =>
        Promise.resolve(resolve()).then(onFulfilled, onRejected);
    return chain;
}

vi.mock('@/lib/supabase/server', () => ({
    createClient: async () => ({ from: (table: string) => makeChain(table) }),
}));

vi.mock('@/lib/auth', () => ({
    getCurrentUser: async () => currentUser,
    isAgencyAdmin: (u: { profile: { role: string } }) => ['agency_admin', 'agency_member'].includes(u.profile.role),
}));

vi.mock('@/lib/billing/tiers', () => ({
    checkFeatureAccess: () => tierError,
}));

function adminUser(agencyId = AGENCY_ID) {
    return {
        id: 'user-1',
        email: 'owner@example.com',
        profile: { role: 'agency_admin' },
        agency: {
            id: agencyId,
            subscription_price_id: 'price_growth',
            subscription_status: 'active',
            beta_ends_at: null,
        },
    };
}

function req(method: string, body?: unknown) {
    return new NextRequest('http://localhost/api/kpis', {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
    });
}

function kpiRow(overrides: Record<string, unknown> = {}) {
    return {
        id: KPI_ID,
        agency_id: AGENCY_ID,
        client_id: null,
        name: 'Appointments booked',
        description: null,
        metric: 'count',
        field: null,
        filters: { outcomes: ['appointment_booked'] },
        position: 0,
        created_at: '2026-12-19T00:00:00Z',
        updated_at: '2026-12-19T00:00:00Z',
        ...overrides,
    };
}

const params = (id: string) => ({ params: Promise.resolve({ id }) });

beforeEach(() => {
    currentUser = adminUser();
    tierError = null;
    queues = {};
    calls = [];
    vi.spyOn(console, 'error').mockImplementation(() => {});
});

// ── POST /api/kpis ───────────────────────────────────────────────────────────

describe('POST /api/kpis', () => {
    it('rejects signed-out requests', async () => {
        currentUser = null;
        const { POST } = await import('./route');
        const res = await POST(req('POST', { name: 'x', metric: 'count' }));
        expect(res.status).toBe(401);
    });

    it('rejects client users', async () => {
        currentUser = { ...adminUser(), profile: { role: 'client_admin' } };
        const { POST } = await import('./route');
        const res = await POST(req('POST', { name: 'x', metric: 'count' }));
        expect(res.status).toBe(403);
        expect(calls).toHaveLength(0);
    });

    it('rejects plans without custom KPIs', async () => {
        tierError = 'Custom KPIs require a Growth plan or higher. Please upgrade.';
        const { POST } = await import('./route');
        const res = await POST(req('POST', { name: 'x', metric: 'count' }));
        expect(res.status).toBe(403);
        expect((await res.json()).error).toMatch(/Growth/);
        expect(calls).toHaveLength(0);
    });

    it('rejects malformed JSON', async () => {
        const { POST } = await import('./route');
        const bad = new NextRequest('http://localhost/api/kpis', { method: 'POST', body: '{nope' });
        const res = await POST(bad);
        expect(res.status).toBe(400);
    });

    it('rejects an average without a field', async () => {
        const { POST } = await import('./route');
        const res = await POST(req('POST', { name: 'Avg', metric: 'average' }));
        expect(res.status).toBe(400);
        expect(calls).toHaveLength(0);
    });

    it('rejects a client that is not in the agency', async () => {
        queues.clients = [{ data: [] }];
        const { POST } = await import('./route');
        const res = await POST(req('POST', { name: 'x', metric: 'count', client_id: CLIENT_ID }));
        expect(res.status).toBe(404);
        expect((await res.json()).error).toBe('Client not found');
        expect(calls.some((c) => c.table === 'custom_kpis')).toBe(false);
    });

    it('enforces the per-agency limit', async () => {
        queues.custom_kpis = [{ count: 20 }];
        const { POST } = await import('./route');
        const res = await POST(req('POST', { name: 'One more', metric: 'count' }));
        expect(res.status).toBe(400);
        expect((await res.json()).error).toMatch(/up to 20/);
    });

    it('creates a KPI scoped to the caller\'s agency, ignoring any agency_id in the body', async () => {
        queues.custom_kpis = [{ count: 2 }, { data: kpiRow() }];
        const { POST } = await import('./route');

        const res = await POST(
            req('POST', {
                name: '  Appointments booked  ',
                metric: 'count',
                filters: { outcomes: ['appointment_booked'] },
                agency_id: OTHER_AGENCY_ID,
            }),
        );

        expect(res.status).toBe(201);
        const insert = calls
            .flatMap((c) => c.ops)
            .find((o) => o.method === 'insert')?.args[0] as Record<string, unknown>;
        expect(insert.agency_id).toBe(AGENCY_ID);
        expect(insert.name).toBe('Appointments booked');
        expect(insert.position).toBe(2);
        expect(insert.client_id).toBeNull();
        expect(insert.field).toBeNull();
    });

    it('rejects agents from another agency', async () => {
        const agent = '11111111-1111-4111-8111-111111111111';
        queues.agents = [{ data: [] }];
        const { POST } = await import('./route');
        const res = await POST(req('POST', { name: 'x', metric: 'count', filters: { agent_ids: [agent] } }));
        expect(res.status).toBe(404);
        expect((await res.json()).error).toMatch(/agents/);
    });
});

// ── GET /api/kpis ────────────────────────────────────────────────────────────

describe('GET /api/kpis', () => {
    it('returns only the caller\'s agency KPIs', async () => {
        queues.custom_kpis = [{ data: [kpiRow()] }];
        const { GET } = await import('./route');
        const res = await GET();
        expect(res.status).toBe(200);
        expect((await res.json()).data).toHaveLength(1);

        const eq = calls.flatMap((c) => c.ops).find((o) => o.method === 'eq');
        expect(eq?.args).toEqual(['agency_id', AGENCY_ID]);
    });

    it('rejects client users', async () => {
        currentUser = { ...adminUser(), profile: { role: 'client_member' } };
        const { GET } = await import('./route');
        expect((await GET()).status).toBe(403);
    });
});

// ── PATCH /api/kpis/[id] ─────────────────────────────────────────────────────

describe('PATCH /api/kpis/[id]', () => {
    it('rejects a malformed id', async () => {
        const { PATCH } = await import('./[id]/route');
        const res = await PATCH(req('PATCH', { name: 'x' }), params('not-a-uuid'));
        expect(res.status).toBe(400);
    });

    it('rejects an empty update', async () => {
        const { PATCH } = await import('./[id]/route');
        const res = await PATCH(req('PATCH', {}), params(KPI_ID));
        expect(res.status).toBe(400);
    });

    it('returns 404 when the KPI is not in the caller\'s agency', async () => {
        queues.custom_kpis = [{ data: null, error: { code: 'PGRST116' } }];
        const { PATCH } = await import('./[id]/route');
        const res = await PATCH(req('PATCH', { name: 'Renamed' }), params(KPI_ID));
        expect(res.status).toBe(404);
    });

    it('renames a KPI and keeps everything else', async () => {
        queues.custom_kpis = [{ data: kpiRow() }, { data: kpiRow({ name: 'Renamed' }) }];
        const { PATCH } = await import('./[id]/route');
        const res = await PATCH(req('PATCH', { name: 'Renamed' }), params(KPI_ID));
        expect(res.status).toBe(200);

        const update = calls.flatMap((c) => c.ops).find((o) => o.method === 'update')?.args[0] as Record<string, unknown>;
        expect(update.name).toBe('Renamed');
        expect(update.metric).toBe('count');
        expect(update.filters).toEqual({ outcomes: ['appointment_booked'] });
    });

    it('clears the field when the metric changes from average to count', async () => {
        queues.custom_kpis = [
            { data: kpiRow({ metric: 'average', field: 'call_score', filters: {} }) },
            { data: kpiRow({ metric: 'count', field: null, filters: {} }) },
        ];
        const { PATCH } = await import('./[id]/route');
        const res = await PATCH(req('PATCH', { metric: 'count' }), params(KPI_ID));
        expect(res.status).toBe(200);

        const update = calls.flatMap((c) => c.ops).find((o) => o.method === 'update')?.args[0] as Record<string, unknown>;
        expect(update.metric).toBe('count');
        expect(update.field).toBeNull();
    });

    it('rejects switching to average without choosing a field', async () => {
        queues.custom_kpis = [{ data: kpiRow() }];
        const { PATCH } = await import('./[id]/route');
        const res = await PATCH(req('PATCH', { metric: 'average' }), params(KPI_ID));
        expect(res.status).toBe(400);
        expect(calls.flatMap((c) => c.ops).some((o) => o.method === 'update')).toBe(false);
    });

    it('rejects moving a KPI to a client outside the agency', async () => {
        queues.custom_kpis = [{ data: kpiRow() }];
        queues.clients = [{ data: [] }];
        const { PATCH } = await import('./[id]/route');
        const res = await PATCH(req('PATCH', { client_id: CLIENT_ID }), params(KPI_ID));
        expect(res.status).toBe(404);
        expect(calls.flatMap((c) => c.ops).some((o) => o.method === 'update')).toBe(false);
    });
});

// ── DELETE /api/kpis/[id] ────────────────────────────────────────────────────

describe('DELETE /api/kpis/[id]', () => {
    it('deletes within the caller\'s agency only', async () => {
        queues.custom_kpis = [{ data: [{ id: KPI_ID }] }];
        const { DELETE } = await import('./[id]/route');
        const res = await DELETE(req('DELETE'), params(KPI_ID));
        expect(res.status).toBe(200);

        const eqs = calls.flatMap((c) => c.ops).filter((o) => o.method === 'eq').map((o) => o.args);
        expect(eqs).toContainEqual(['agency_id', AGENCY_ID]);
        expect(eqs).toContainEqual(['id', KPI_ID]);
    });

    it('returns 404 when nothing was deleted', async () => {
        queues.custom_kpis = [{ data: [] }];
        const { DELETE } = await import('./[id]/route');
        const res = await DELETE(req('DELETE'), params(KPI_ID));
        expect(res.status).toBe(404);
    });

    it('rejects client users', async () => {
        currentUser = { ...adminUser(), profile: { role: 'client_admin' } };
        const { DELETE } = await import('./[id]/route');
        const res = await DELETE(req('DELETE'), params(KPI_ID));
        expect(res.status).toBe(403);
        expect(calls).toHaveLength(0);
    });
});
