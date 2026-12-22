import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createFakeSupabase } from '@/lib/dnc/testing/fake-supabase';
import type { ProcessedCall } from './post-process';

const pending: Promise<unknown>[] = [];
const meter = vi.fn();
vi.mock('@vercel/functions', () => ({ waitUntil: (p: Promise<unknown>) => { pending.push(p); } }));
vi.mock('@/lib/realtime/broadcast', () => ({ broadcastCallUpdate: async () => {}, broadcastTranscriptUpdate: async () => {} }));
vi.mock('@/lib/billing/metered', () => ({ reportMeteredUsage: meter }));
vi.mock('@/lib/integrations/resolve', () => ({
    resolveIntegrations: async () => ({ integrations: {}, source: {} }),
    createTokenRefreshCallback: () => async () => {},
}));
vi.mock('@/lib/workflows/executor', () => ({ executeWorkflows: async () => [] }));

const { runPostProcessingPipeline } = await import('./post-process');

const rpc = vi.fn();
const call: ProcessedCall = {
    callId: 'ext-call-1', agentId: 'agent-1', agentName: 'Alex', agencyId: 'agency-1', clientId: 'client-1',
    provider: 'retell', status: 'completed', direction: 'outbound', durationSeconds: 90, costCents: 0,
    toNumber: '+14155550100', startedAt: '2026-01-01T00:00:00Z', endedAt: '2026-01-01T00:01:30Z',
    isCallStarted: false, isCallEnded: true, resolvedKeySource: { retell: 'platform' },
};

async function run() {
    const fake = createFakeSupabase((table) => {
        if (table === 'clients') return { data: { billing_type: 'per_minute', billing_amount_cents: 20 } };
        if (table === 'agencies') return { data: { stripe_customer_id: 'cus_1' } };
        return {};
    });
    runPostProcessingPipeline({ ...fake.client, rpc } as never, call);
    await vi.runAllTimersAsync();
    await Promise.allSettled(pending.splice(0));
}

let errors: ReturnType<typeof vi.spyOn>;
const logged = () => errors.mock.calls.map((c: unknown[]) => c.join(' ')).filter((l: string) => l.includes('BILLING FAILED'));
const ok = { error: null, status: 200 };
const dbError = { error: { code: '57014' }, status: 500 };

beforeEach(() => {
    vi.useFakeTimers();
    pending.length = 0;
    meter.mockReset().mockResolvedValue(undefined);
    rpc.mockReset().mockResolvedValue(ok);
    errors = vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => vi.useRealTimers());

describe('billing retries', () => {
    it('retries the usage increment after a database error', async () => {
        rpc.mockResolvedValueOnce(dbError);
        await run();
        expect(rpc).toHaveBeenCalledTimes(2);
        expect(logged()).toEqual([]);
    });

    it.each([
        ['a network failure', { error: { code: '' }, status: 0 }],
        ['a gateway timeout', { error: { message: 'timeout' }, status: 504 }],
    ])('does not repeat the increment after %s, which may have applied', async (_n, result) => {
        rpc.mockResolvedValue(result);
        await run();
        expect(rpc).toHaveBeenCalledTimes(1);
        expect(logged()).toHaveLength(1);
    });

    it('gives up after three tries with one log naming the call, agency and seconds', async () => {
        rpc.mockResolvedValue(dbError);
        await run();
        expect(rpc).toHaveBeenCalledTimes(3);
        expect(logged()).toHaveLength(1);
        expect(logged()[0]).toContain('call ext-call-1 (agency agency-1, 90 seconds)');
        expect(logged()[0]).not.toContain('4155550100');
    });

    it('retries Stripe with the same identifier', async () => {
        meter.mockRejectedValueOnce(new Error('network'));
        await run();
        expect(meter.mock.calls.map((c) => c[0].identifier)).toEqual(['retell_call_ext-call-1', 'retell_call_ext-call-1']);
        expect(logged()).toEqual([]);
    });

    it('treats a duplicate identifier as already reported', async () => {
        meter.mockRejectedValueOnce(new Error('network'))
            .mockRejectedValue(new Error('An event already exists with identifier retell_call_ext-call-1.'));
        await run();
        expect(meter).toHaveBeenCalledTimes(2);
        expect(logged()).toEqual([]);
    });

    it('logs once when Stripe keeps failing', async () => {
        meter.mockRejectedValue(new Error('down'));
        await run();
        expect(meter).toHaveBeenCalledTimes(3);
        expect(logged()).toHaveLength(1);
    });
});
