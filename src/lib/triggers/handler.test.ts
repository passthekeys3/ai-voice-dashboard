import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSupabase, type RecordedOp } from '@/lib/dnc/testing/fake-supabase';
import type { TriggerContext } from './handler';

const AGENCY_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const AGENT_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const initiateCall = vi.fn();
let dnc: { data?: unknown; error?: unknown };

vi.mock('@/lib/calls/initiate', () => ({ initiateCall: (...a: unknown[]) => initiateCall(...a) }));
vi.mock('@/lib/providers/resolve-keys', () => ({
    resolveProviderApiKeys: async () => ({}),
    getProviderKey: () => 'provider-key',
}));
vi.mock('@/lib/experiments/apply', () => ({
    applyExperiment: async ({ callParams }: { callParams: unknown }) => ({ callParams }),
}));

function makeFake() {
    return createFakeSupabase((table: string, ops: RecordedOp[]) => {
        if (table === 'do_not_call_numbers') return dnc;
        if (table === 'agents') {
            return { data: { id: AGENT_ID, external_id: 'ext', provider: 'retell', name: 'Alex', client_id: null, config: {} } };
        }
        if (table === 'scheduled_calls' && ops.some((o) => o.method === 'insert')) return { data: { id: 'sc-1' } };
        return {};
    });
}

function ctx(fake: ReturnType<typeof makeFake>, overrides: Partial<TriggerContext> = {}): TriggerContext {
    return {
        supabase: fake.client as unknown as TriggerContext['supabase'],
        agencyId: AGENCY_ID,
        triggerSource: 'api_trigger',
        triggerConfig: { enabled: true },
        callingWindow: null,
        phoneNumber: '+14155550100',
        agentId: AGENT_ID,
        logTable: 'api_trigger_log',
        requestPayload: {},
        ...overrides,
    };
}

beforeEach(() => {
    initiateCall.mockReset();
    initiateCall.mockResolvedValue({ success: true, callId: 'prov-1' });
    dnc = { data: [] };
    vi.spyOn(console, 'error').mockImplementation(() => {});
});

const branches: [string, Partial<TriggerContext>][] = [
    ['immediate call', {}],
    ['scheduled call', { scheduledAt: new Date(Date.now() + 3_600_000).toISOString() }],
];

describe.each(branches)('handleTriggerCall do-not-call enforcement: %s', (_name, overrides) => {
    it('goes ahead for a number that is not listed', async () => {
        const { handleTriggerCall } = await import('./handler');
        const fake = makeFake();
        const res = await handleTriggerCall(ctx(fake, overrides));
        expect(res.status).toBe(200);
        if (overrides.scheduledAt) {
            expect(fake.on('scheduled_calls', 'insert')).toHaveLength(1);
            expect(initiateCall).not.toHaveBeenCalled();
        } else {
            expect(initiateCall).toHaveBeenCalledTimes(1);
        }
    });

    it('returns 403 do_not_call, logs a failed trigger, and neither dials nor schedules', async () => {
        dnc = { data: [{ phone: '+14155550100' }] };
        const { handleTriggerCall } = await import('./handler');
        const fake = makeFake();
        const res = await handleTriggerCall(ctx(fake, overrides));

        expect(res.status).toBe(403);
        expect(await res.json()).toEqual({ error: 'This number is on your do-not-call list.', code: 'do_not_call' });
        expect(initiateCall).not.toHaveBeenCalled();
        expect(fake.on('scheduled_calls', 'insert')).toHaveLength(0);
        const log = fake.on('api_trigger_log', 'insert')[0].ops.find((o) => o.method === 'insert')!.args[0];
        expect(log).toMatchObject({ status: 'failed', error_message: 'This number is on your do-not-call list.', agency_id: AGENCY_ID });
    });

    it('returns 503 and neither dials nor schedules when the lookup fails', async () => {
        dnc = { error: { code: '57014' } };
        const { handleTriggerCall } = await import('./handler');
        const fake = makeFake();
        const res = await handleTriggerCall(ctx(fake, overrides));

        expect(res.status).toBe(503);
        expect(initiateCall).not.toHaveBeenCalled();
        expect(fake.on('scheduled_calls', 'insert')).toHaveLength(0);
    });
});

describe('handleTriggerCall do-not-call scoping', () => {
    it("looks the number up in the trigger's own agency", async () => {
        const { handleTriggerCall } = await import('./handler');
        const fake = makeFake();
        await handleTriggerCall(ctx(fake));
        const q = fake.on('do_not_call_numbers')[0];
        expect(q.ops.find((o) => o.method === 'eq')!.args).toEqual(['agency_id', AGENCY_ID]);
    });

    it('does not reach the list when the trigger is disabled', async () => {
        const { handleTriggerCall } = await import('./handler');
        const fake = makeFake();
        const res = await handleTriggerCall(ctx(fake, { triggerConfig: { enabled: false } }));
        expect(res.status).toBe(403);
        expect(fake.on('do_not_call_numbers')).toHaveLength(0);
    });
});

describe('handleTriggerCall calling hours', () => {
    const callingWindow = { enabled: true, start_hour: 9, end_hour: 20, days_of_week: [1, 2, 3, 4, 5] };
    // +1 415 is San Francisco. This is Monday, 7 AM there.
    beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-21T15:00:00Z') }); });
    afterEach(() => { vi.useRealTimers(); });
    const inserted = (fake: ReturnType<typeof makeFake>) =>
        fake.on('scheduled_calls', 'insert')[0].ops.find((o) => o.method === 'insert')!.args[0];

    it('holds a call asked for too early until the hours open', async () => {
        const { handleTriggerCall } = await import('./handler');
        const fake = makeFake();
        const body = await (await handleTriggerCall(ctx(fake, { callingWindow }))).json();
        expect(initiateCall).not.toHaveBeenCalled();
        expect(body).toMatchObject({ status: 'scheduled', scheduled_at: '2026-12-21T17:00:00.000Z' });
        expect(inserted(fake)).toMatchObject({ timezone_delayed: true, original_scheduled_at: '2026-12-21T15:00:00.000Z' });
    });

    it('calls right away inside the hours', async () => {
        vi.setSystemTime(new Date('2026-12-21T18:00:00Z'));
        const { handleTriggerCall } = await import('./handler');
        await handleTriggerCall(ctx(makeFake(), { callingWindow }));
        expect(initiateCall).toHaveBeenCalledTimes(1);
    });

    it('moves a requested time outside the hours, and keeps one inside them', async () => {
        const { handleTriggerCall } = await import('./handler');
        const saturday = makeFake();
        await handleTriggerCall(ctx(saturday, { callingWindow, scheduledAt: '2027-01-16T20:00:00Z' }));
        expect(inserted(saturday)).toMatchObject({ scheduled_at: '2027-01-18T17:00:00.000Z', timezone_delayed: true });

        const tuesday = makeFake();
        await handleTriggerCall(ctx(tuesday, { callingWindow, scheduledAt: '2027-01-19T20:00:00Z' }));
        expect(inserted(tuesday)).toMatchObject({ scheduled_at: '2027-01-19T20:00:00.000Z', timezone_delayed: false });
    });
});
