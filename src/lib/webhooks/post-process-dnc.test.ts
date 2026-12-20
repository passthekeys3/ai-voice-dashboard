import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createFakeSupabase, type RecordedOp, type Result } from '@/lib/dnc/testing/fake-supabase';
import type { ProcessedCall } from './post-process';

const pending: Promise<unknown>[] = [];
vi.mock('@vercel/functions', () => ({ waitUntil: (p: Promise<unknown>) => { pending.push(p); } }));
vi.mock('@/lib/realtime/broadcast', () => ({ broadcastCallUpdate: async () => {}, broadcastTranscriptUpdate: async () => {} }));
vi.mock('@/lib/webhooks/forward', () => ({ forwardToWebhook: async () => {} }));
vi.mock('@/lib/billing/usage', () => ({ accumulateUsage: async () => {} }));
vi.mock('@/lib/analysis/call-analyzer', () => ({ analyzeCallTranscript: async () => null, shouldAnalyzeCall: () => false }));
vi.mock('@/lib/integrations/resolve', () => ({
    resolveIntegrations: async () => ({ integrations: {}, source: {} }),
    createTokenRefreshCallback: () => async () => {},
}));
vi.mock('@/lib/workflows/executor', () => ({ executeWorkflows: async () => {} }));

let dncWrite: Result;
let fake: ReturnType<typeof createFakeSupabase>;

function baseCall(overrides: Partial<ProcessedCall> = {}): ProcessedCall {
    return {
        callId: 'ext-call-1',
        agentId: 'agent-1',
        agentName: 'Alex',
        agencyId: 'agency-1',
        clientId: null,
        provider: 'retell',
        status: 'completed',
        direction: 'outbound',
        durationSeconds: 6, // opt-out calls are often shorter than any analysis minimum
        costCents: 0,
        fromNumber: '+14155550000',
        toNumber: '(415) 555-0100',
        startedAt: new Date().toISOString(),
        endedAt: new Date().toISOString(),
        transcript: 'Agent: Hi, is this Sam?\nUser: Please stop calling me.',
        isCallStarted: false,
        isCallEnded: true,
        resolvedKeySource: {},
        ...overrides,
    };
}

async function run(call: ProcessedCall) {
    const { runPostProcessingPipeline } = await import('./post-process');
    runPostProcessingPipeline(fake.client as never, call);
    await Promise.allSettled(pending.splice(0));
}

const upserts = () => fake.on('do_not_call_numbers', 'upsert')
    .map((q) => q.ops.find((o) => o.method === 'upsert')!.args[0] as Record<string, unknown>[])
    .flat();

beforeEach(() => {
    pending.length = 0;
    dncWrite = { data: [{ id: 'new' }] };
    fake = createFakeSupabase((table: string, _ops: RecordedOp[]) => (table === 'do_not_call_numbers' ? dncWrite : {}));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'info').mockImplementation(() => {});
});

describe('do-not-call capture in the post-process pipeline', () => {
    it('outbound: adds the number that was dialed, with source, phrase and call id', async () => {
        await run(baseCall());
        expect(upserts()).toEqual([{
            agency_id: 'agency-1',
            phone: '+14155550100',
            source: 'call_request',
            reason: 'stop calling me',
            call_external_id: 'ext-call-1',
            created_by: null,
        }]);
    });

    it('inbound: adds the number that called in', async () => {
        await run(baseCall({ direction: 'inbound', fromNumber: '+14155550123', toNumber: '+14155550000' }));
        expect(upserts().map((r) => r.phone)).toEqual(['+14155550123']);
    });

    it('works for every agency, with no AI-analysis opt-in and a 6-second call', async () => {
        await run(baseCall({ clientId: null, durationSeconds: 6 }));
        expect(upserts()).toHaveLength(1);
    });

    it('inbound: a caller talking about third-party callers adds nothing', async () => {
        await run(baseCall({
            direction: 'inbound',
            fromNumber: '+14155550123',
            toNumber: '+14155550000',
            transcript: 'Agent: Thanks for calling.\nUser: I need debt collectors to stop calling me',
        }));
        expect(upserts()).toHaveLength(0);
    });

    it.each([
        ['a web call with no number', { toNumber: undefined }],
        ['a web call with a non-phone value', { toNumber: 'web_call' }],
        ['voicemail', { isVoicemail: true }],
        ['a call that has not ended', { isCallEnded: false, isCallStarted: true }],
        ['a call with no transcript', { transcript: undefined }],
        ['a transcript with no request', { transcript: 'Agent: Hi\nUser: Sure, tell me more.' }],
        ['a request only the agent said', { transcript: "Agent: I'll stop calling you if you ask.\nUser: ok" }],
    ])('does nothing for %s', async (_n, overrides) => {
        await run(baseCall(overrides as Partial<ProcessedCall>));
        expect(upserts()).toHaveLength(0);
    });

    it('never throws and never logs the number or transcript when the write fails', async () => {
        dncWrite = { error: { code: '42501' } };
        const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
        await expect(run(baseCall())).resolves.toBeUndefined();
        const logged = errSpy.mock.calls.flat().join(' ');
        expect(logged).toMatch(/Do-not-call capture error/);
        expect(logged).not.toMatch(/555|stop calling/);
    });
});
