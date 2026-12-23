import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';

const AGENCY_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const AGENT_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const NUMBER_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const CAMPAIGN_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';

let currentUser: unknown = null;
let tierError: string | null = null;
let queues: Record<string, { data?: unknown; error?: unknown }[]> = {};
let calls: { table: string; ops: { method: string; args: unknown[] }[] }[] = [];

function makeChain(table: string) {
    const entry = { table, ops: [] as { method: string; args: unknown[] }[] };
    calls.push(entry);
    const chain: Record<string, unknown> = {};
    for (const method of ['select', 'insert', 'update', 'delete', 'eq', 'in', 'is', 'order', 'limit', 'single']) {
        chain[method] = (...args: unknown[]) => {
            entry.ops.push({ method, args });
            return chain;
        };
    }
    chain.then = (onFulfilled: (v: unknown) => unknown, onRejected?: (e: unknown) => unknown) => {
        const next = queues[table]?.shift() ?? { data: null, error: null };
        return Promise.resolve({ data: next.data ?? null, error: next.error ?? null }).then(onFulfilled, onRejected);
    };
    return chain;
}

vi.mock('@/lib/supabase/server', () => ({
    createClient: async () => ({
        from: (table: string) => makeChain(table),
        rpc: async () => ({ data: [], error: null }),
    }),
}));
vi.mock('@/lib/auth', () => ({
    getCurrentUser: async () => currentUser,
    isAgencyAdmin: (u: { profile: { role: string } }) => ['agency_admin', 'agency_member'].includes(u.profile.role),
}));
vi.mock('@/lib/billing/tiers', () => ({ checkFeatureAccess: () => tierError }));

const admin = {
    id: 'user-1',
    email: 'owner@example.com',
    profile: { role: 'agency_admin' },
    agency: { id: AGENCY_ID, subscription_price_id: 'price_growth', subscription_status: 'active', beta_ends_at: null },
};

function req(method: string, body?: unknown) {
    return new NextRequest('http://localhost/api/campaigns', {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
    });
}

function validBody(overrides: Record<string, unknown> = {}) {
    return {
        name: 'Reactivation',
        agent_id: AGENT_ID,
        consent_confirmed: true,
        calls_per_batch: 2,
        contacts: [
            { phone: '(415) 555-0100', name: 'Ana', variables: { first_name: 'Ana' } },
            { phone: '+14155550101' },
            { phone: '+14155550101' }, // duplicate
            { phone: 'nope' },
        ],
        ...overrides,
    };
}

function opsFor(table: string, method: string) {
    return calls.filter((c) => c.table === table).flatMap((c) => c.ops.filter((o) => o.method === method));
}

beforeEach(() => {
    currentUser = admin;
    tierError = null;
    queues = {};
    calls = [];
});

describe('POST /api/campaigns', () => {
    it('rejects users below the Growth plan', async () => {
        tierError = 'Outbound Campaigns require a Growth plan or higher. Please upgrade.';
        const { POST } = await import('./route');
        const res = await POST(req('POST', validBody()));
        expect(res.status).toBe(403);
    });

    it('rejects client users', async () => {
        currentUser = { ...admin, profile: { role: 'client_admin' } };
        const { POST } = await import('./route');
        expect((await POST(req('POST', validBody()))).status).toBe(403);
    });

    it('requires the consent confirmation', async () => {
        const { POST } = await import('./route');
        const res = await POST(req('POST', validBody({ consent_confirmed: false })));
        expect(res.status).toBe(400);
        expect((await res.json()).error).toMatch(/agreed to be called/);
    });

    it('rejects an ElevenLabs agent', async () => {
        queues.agents = [{ data: { id: AGENT_ID, provider: 'elevenlabs' } }];
        const { POST } = await import('./route');
        const res = await POST(req('POST', validBody()));
        expect(res.status).toBe(400);
    });

    it('needs a caller ID for Retell when the agent has no number', async () => {
        queues.agents = [{ data: { id: AGENT_ID, provider: 'retell' } }];
        queues.phone_numbers = [{ data: [] }];
        const { POST } = await import('./route');
        const res = await POST(req('POST', validBody()));
        expect(res.status).toBe(400);
        expect((await res.json()).error).toMatch(/phone number/);
    });

    it('creates the campaign and one staggered call per valid, unique contact', async () => {
        queues.agents = [{ data: { id: AGENT_ID, provider: 'retell' } }];
        queues.phone_numbers = [{ data: [{ id: NUMBER_ID, outbound_agent_id: AGENT_ID, agent_id: null, status: 'active' }] }];
        queues.call_campaigns = [{ data: { id: CAMPAIGN_ID, name: 'Reactivation' } }];
        queues.scheduled_calls = [{ data: null }];
        const { POST } = await import('./route');
        const res = await POST(req('POST', validBody()));
        expect(res.status).toBe(201);
        const json = await res.json();
        expect(json.summary).toMatchObject({ scheduled: 2, skipped_invalid: 1, skipped_duplicates: 1 });

        const campaignInsert = opsFor('call_campaigns', 'insert')[0].args[0] as Record<string, unknown>;
        expect(campaignInsert).toMatchObject({ agency_id: AGENCY_ID, from_number_id: NUMBER_ID, total_contacts: 2, calls_per_batch: 2 });

        const rows = opsFor('scheduled_calls', 'insert')[0].args[0] as Record<string, unknown>[];
        expect(rows).toHaveLength(2);
        expect(rows[0]).toMatchObject({
            to_number: '+14155550100',
            contact_name: 'Ana',
            campaign_id: CAMPAIGN_ID,
            from_number_id: NUMBER_ID,
            status: 'pending',
            trigger_source: 'campaign',
            metadata: { campaign_id: CAMPAIGN_ID, variables: { first_name: 'Ana' } },
        });
    });

    describe('do-not-call list', () => {
        function readyQueues() {
            queues.agents = [{ data: { id: AGENT_ID, provider: 'retell' } }];
            queues.phone_numbers = [{ data: [{ id: NUMBER_ID, outbound_agent_id: AGENT_ID, agent_id: null, status: 'active' }] }];
            queues.call_campaigns = [{ data: { id: CAMPAIGN_ID, name: 'Reactivation' } }];
            queues.scheduled_calls = [{ data: null }];
        }

        it('drops listed contacts before creating the campaign and reports how many', async () => {
            readyQueues();
            queues.do_not_call_numbers = [{ data: [{ phone: '+14155550100' }] }];
            const { POST } = await import('./route');
            const res = await POST(req('POST', validBody()));
            expect(res.status).toBe(201);
            expect((await res.json()).summary).toMatchObject({ scheduled: 1, skipped_do_not_call: 1 });

            const campaignInsert = opsFor('call_campaigns', 'insert')[0].args[0] as Record<string, unknown>;
            expect(campaignInsert.total_contacts).toBe(1);
            const rows = opsFor('scheduled_calls', 'insert')[0].args[0] as Record<string, unknown>[];
            expect(rows.map((r) => r.to_number)).toEqual(['+14155550101']);
            expect(opsFor('do_not_call_numbers', 'eq').map((o) => o.args)).toContainEqual(['agency_id', AGENCY_ID]);
        });

        it('returns 400 and creates nothing when every contact is listed', async () => {
            readyQueues();
            queues.do_not_call_numbers = [{ data: [{ phone: '+14155550100' }, { phone: '+14155550101' }] }];
            const { POST } = await import('./route');
            const res = await POST(req('POST', validBody()));
            expect(res.status).toBe(400);
            expect((await res.json()).code).toBe('do_not_call');
            expect(opsFor('call_campaigns', 'insert')).toHaveLength(0);
            expect(opsFor('scheduled_calls', 'insert')).toHaveLength(0);
        });

        it('returns 503 and creates nothing when the lookup fails', async () => {
            readyQueues();
            queues.do_not_call_numbers = [{ error: { code: '57014' } }];
            const { POST } = await import('./route');
            const res = await POST(req('POST', validBody()));
            expect(res.status).toBe(503);
            expect(opsFor('call_campaigns', 'insert')).toHaveLength(0);
            expect(opsFor('scheduled_calls', 'insert')).toHaveLength(0);
        });
    });

    it('rolls back the campaign when scheduling the calls fails', async () => {
        queues.agents = [{ data: { id: AGENT_ID, provider: 'retell' } }];
        queues.phone_numbers = [{ data: [{ id: NUMBER_ID, outbound_agent_id: AGENT_ID, status: 'active' }] }];
        queues.call_campaigns = [{ data: { id: CAMPAIGN_ID } }, { data: null }];
        queues.scheduled_calls = [{ error: { code: '23505' } }];
        const { POST } = await import('./route');
        const res = await POST(req('POST', validBody()));
        expect(res.status).toBe(500);
        expect(opsFor('call_campaigns', 'delete')).toHaveLength(1);
    });

    it('rejects a picked number from another agency', async () => {
        queues.agents = [{ data: { id: AGENT_ID, provider: 'retell' } }];
        queues.phone_numbers = [{ data: [] }];
        const { POST } = await import('./route');
        const res = await POST(req('POST', validBody({ from_number_id: NUMBER_ID })));
        expect(res.status).toBe(404);
    });
});

describe('PATCH /api/campaigns/[id]', () => {
    const ctx = { params: Promise.resolve({ id: CAMPAIGN_ID }) };

    it('pauses pending calls only', async () => {
        queues.call_campaigns = [{ data: { id: CAMPAIGN_ID, status: 'active', calls_per_batch: 10 } }, { data: null }];
        queues.scheduled_calls = [{ data: [{ id: '1' }, { id: '2' }] }];
        const { PATCH } = await import('./[id]/route');
        const res = await PATCH(req('PATCH', { action: 'pause' }), ctx);
        expect(res.status).toBe(200);
        expect((await res.json()).data).toEqual({ status: 'paused', changed: 2 });
        const eqs = opsFor('scheduled_calls', 'eq').map((o) => o.args);
        expect(eqs).toContainEqual(['status', 'pending']);
        expect(eqs).toContainEqual(['agency_id', AGENCY_ID]);
    });

    it('resumes paused calls re-staggered from now', async () => {
        queues.call_campaigns = [{ data: { id: CAMPAIGN_ID, status: 'paused', calls_per_batch: 1 } }, { data: null }];
        queues.scheduled_calls = [{ data: [{ id: '1' }, { id: '2' }] }, { data: null }, { data: null }];
        const { PATCH } = await import('./[id]/route');
        const res = await PATCH(req('PATCH', { action: 'resume' }), ctx);
        expect((await res.json()).data).toEqual({ status: 'active', changed: 2 });
        const updates = opsFor('scheduled_calls', 'update').map((o) => o.args[0] as { scheduled_at: string });
        expect(updates).toHaveLength(2);
        expect(new Date(updates[1].scheduled_at).getTime() - new Date(updates[0].scheduled_at).getTime()).toBe(5 * 60_000);
    });

    it('refuses to change a cancelled campaign', async () => {
        queues.call_campaigns = [{ data: { id: CAMPAIGN_ID, status: 'cancelled', calls_per_batch: 10 } }];
        const { PATCH } = await import('./[id]/route');
        expect((await PATCH(req('PATCH', { action: 'resume' }), ctx)).status).toBe(409);
    });

    it('returns 404 for a campaign outside the agency', async () => {
        queues.call_campaigns = [{ data: null }];
        const { PATCH } = await import('./[id]/route');
        expect((await PATCH(req('PATCH', { action: 'cancel' }), ctx)).status).toBe(404);
    });

    it('rejects unknown actions', async () => {
        const { PATCH } = await import('./[id]/route');
        expect((await PATCH(req('PATCH', { action: 'delete' }), ctx)).status).toBe(400);
    });
});

describe('campaign calling hours', () => {
    const hours = { enabled: true, start_hour: 9, end_hour: 20, days_of_week: [1, 2, 3, 4, 5] };
    // Saturday. The contacts are in San Francisco, where Monday 9 AM is 17:00 UTC.
    beforeEach(() => {
        vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-26T20:00:00Z') });
        currentUser = { ...admin, agency: { ...admin.agency, calling_window: hours } };
    });
    afterEach(() => { vi.useRealTimers(); });

    it('plans a campaign started at the weekend for Monday morning, at its pace', async () => {
        queues.agents = [{ data: { id: AGENT_ID, provider: 'retell' } }];
        queues.phone_numbers = [{ data: [{ id: NUMBER_ID, outbound_agent_id: AGENT_ID, agent_id: null, status: 'active' }] }];
        queues.call_campaigns = [{ data: { id: CAMPAIGN_ID, name: 'Reactivation' } }];
        queues.scheduled_calls = [{ data: null }];
        const { POST } = await import('./route');
        const json = await (await POST(req('POST', validBody({ calls_per_batch: 1 })))).json();
        const rows = opsFor('scheduled_calls', 'insert')[0].args[0] as { scheduled_at: string }[];
        expect(rows.map((r) => r.scheduled_at)).toEqual(['2026-12-28T17:00:00.000Z', '2026-12-28T17:05:00.000Z']);
        expect(json.summary.last_call_at).toBe('2026-12-28T17:05:00.000Z');
    });

    it('does the same when a campaign is resumed', async () => {
        queues.call_campaigns = [{ data: { id: CAMPAIGN_ID, status: 'paused', calls_per_batch: 1 } }, { data: null }];
        queues.scheduled_calls = [{ data: [{ id: '1', lead_timezone: 'America/New_York' }, { id: '2', lead_timezone: 'America/New_York' }] }, { data: null }, { data: null }];
        const { PATCH } = await import('./[id]/route');
        await PATCH(req('PATCH', { action: 'resume' }), { params: Promise.resolve({ id: CAMPAIGN_ID }) });
        const updates = opsFor('scheduled_calls', 'update').map((o) => (o.args[0] as { scheduled_at: string }).scheduled_at);
        expect(updates).toEqual(['2026-12-28T14:00:00.000Z', '2026-12-28T14:05:00.000Z']);
    });
});
