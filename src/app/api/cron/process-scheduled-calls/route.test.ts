import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';
import { createFakeSupabase, type RecordedOp } from '@/lib/dnc/testing/fake-supabase';

const AGENCY_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const initiateCall = vi.fn();
let fake: ReturnType<typeof createFakeSupabase>;
let dnc: { data?: unknown; error?: unknown };
let dueCall: Record<string, unknown>;
/** Calls of the same campaign already waiting for the next opening */
let waiting = 0;

vi.mock('@/lib/supabase/server', () => ({ createServiceClient: () => fake.client }));
vi.mock('@/lib/calls/initiate', () => ({ initiateCall: (...a: unknown[]) => initiateCall(...a) }));
vi.mock('@/lib/providers/resolve-keys', () => ({
    resolveProviderApiKeys: async () => ({}),
    getProviderKey: () => 'provider-key',
}));
vi.mock('@/lib/calls/from-number', () => ({ resolveFromNumber: async () => '+14155550000' }));
vi.mock('@/lib/experiments/apply', () => ({
    applyExperiment: async ({ callParams }: { callParams: unknown }) => ({ callParams }),
}));
vi.mock('@/lib/billing/tiers', () => ({ isSubscriptionActive: () => null }));

const hasMethod = (ops: RecordedOp[], m: string) => ops.some((o) => o.method === m);

function respond(table: string, ops: RecordedOp[]) {
    if (table === 'do_not_call_numbers') return dnc;
    if (table === 'scheduled_calls') {
        const update = ops.find((o) => o.method === 'update');
        if (update) {
            // The optimistic lock hands the row back; later updates return nothing
            return (update.args[0] as { status?: string }).status === 'in_progress' ? { data: { id: dueCall.id } } : {};
        }
        if (hasMethod(ops, 'lte')) return { data: [dueCall] };
        if (hasMethod(ops, 'gte')) return { count: waiting };
    }
    return {};
}

function dueCallRow(overrides: Record<string, unknown> = {}) {
    return {
        id: 'call-1',
        agency_id: AGENCY_ID,
        agent_id: 'agent-1',
        to_number: '+14155550100',
        scheduled_at: new Date().toISOString(),
        retry_count: 0,
        max_retries: 2,
        metadata: {},
        agent: {
            external_id: 'ext-agent',
            provider: 'retell',
            agency_id: AGENCY_ID,
            client_id: null,
            config: {},
            agencies: { calling_window: null, subscription_status: 'active', subscription_price_id: 'p', beta_ends_at: null },
        },
        ...overrides,
    };
}

function req() {
    return new NextRequest('http://localhost/api/cron/process-scheduled-calls', {
        method: 'POST',
        headers: { authorization: 'Bearer test-secret' },
    });
}

function scheduledUpdates() {
    return fake.on('scheduled_calls', 'update').map((q) => q.ops.find((o) => o.method === 'update')!.args[0] as Record<string, unknown>);
}

beforeEach(() => {
    process.env.CRON_SECRET = 'test-secret';
    initiateCall.mockReset();
    initiateCall.mockResolvedValue({ success: true, callId: 'prov-call-1' });
    dnc = { data: [] };
    dueCall = dueCallRow();
    waiting = 0;
    fake = createFakeSupabase(respond);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'info').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('process-scheduled-calls do-not-call enforcement', () => {
    it('dials a number that is not on the list', async () => {
        const { POST } = await import('./route');
        const res = await POST(req());
        expect((await res.json()).results).toEqual([{ id: 'call-1', status: 'completed' }]);
        expect(initiateCall).toHaveBeenCalledTimes(1);
    });

    it('does NOT dial a listed number: cancels the call with the message, and does not retry', async () => {
        dnc = { data: [{ phone: '+14155550100' }] };
        const { POST } = await import('./route');
        const body = await (await POST(req())).json();

        expect(initiateCall).not.toHaveBeenCalled();
        expect(body.results).toEqual([{ id: 'call-1', status: 'cancelled', error: 'This number is on your do-not-call list.' }]);
        const updates = scheduledUpdates();
        expect(updates.at(-1)).toMatchObject({ status: 'cancelled', error_message: 'This number is on your do-not-call list.' });
        expect(updates.some((u) => u.status === 'pending')).toBe(false);
        expect(updates.some((u) => 'retry_count' in u)).toBe(false);
    });

    it("checks the list of the call's own agency", async () => {
        dnc = { data: [{ phone: '+14155550100' }] };
        const { POST } = await import('./route');
        await POST(req());
        const q = fake.on('do_not_call_numbers')[0];
        expect(q.ops.find((o) => o.method === 'eq')!.args).toEqual(['agency_id', AGENCY_ID]);
    });

    it('does NOT dial when the lookup fails: the call goes back to retry', async () => {
        dnc = { error: { code: '57014' } };
        const { POST } = await import('./route');
        const body = await (await POST(req())).json();

        expect(initiateCall).not.toHaveBeenCalled();
        expect(body.results[0]).toMatchObject({ id: 'call-1', status: 'retry' });
        expect(scheduledUpdates().at(-1)).toMatchObject({ status: 'pending', retry_count: 1 });
    });

    it('fails the call for good (still not dialed) once retries run out and the lookup keeps failing', async () => {
        dnc = { error: { code: '57014' } };
        dueCall = dueCallRow({ retry_count: 1, max_retries: 2 });
        const { POST } = await import('./route');
        const body = await (await POST(req())).json();
        expect(initiateCall).not.toHaveBeenCalled();
        expect(body.results[0]).toMatchObject({ status: 'failed' });
    });
});

describe('process-scheduled-calls calling hours', () => {
    const hours = { enabled: true, start_hour: 9, end_hour: 20, days_of_week: [1, 2, 3, 4, 5] };
    const callIn = (zone: string | null, overrides: Record<string, unknown> = {}) => {
        const row = dueCallRow({ lead_timezone: zone, ...overrides });
        (row.agent as { agencies: Record<string, unknown> }).agencies.calling_window = hours;
        return row;
    };

    // Monday, 7 PM in Los Angeles and 10 PM in New York
    beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-22T03:00:00Z') }); });
    afterEach(() => { vi.useRealTimers(); });

    it('dials someone whose clock is inside the hours', async () => {
        dueCall = callIn('America/Los_Angeles');
        const { POST } = await import('./route');
        expect((await (await POST(req())).json()).results).toEqual([{ id: 'call-1', status: 'completed' }]);
    });

    it('does NOT dial someone whose clock is outside them: the call waits for the morning there', async () => {
        dueCall = callIn('America/New_York');
        const { POST } = await import('./route');
        const body = await (await POST(req())).json();
        expect(initiateCall).not.toHaveBeenCalled();
        expect(body.results).toEqual([{ id: 'call-1', status: 'rescheduled' }]);
        expect(scheduledUpdates().at(-1)).toMatchObject({ status: 'pending', scheduled_at: '2026-12-22T14:00:00.000Z', timezone_delayed: true });
    });

    it('queues a campaign call behind the ones already waiting, at the campaign\'s pace', async () => {
        dueCall = callIn('America/New_York', { campaign_id: 'camp-1', campaign: { calls_per_batch: 5 } });
        waiting = 12;
        const { POST } = await import('./route');
        await POST(req());
        expect(scheduledUpdates().at(-1)).toMatchObject({ scheduled_at: '2026-12-22T14:10:00.000Z' });
    });
});
