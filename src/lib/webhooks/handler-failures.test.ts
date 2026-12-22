import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextResponse } from 'next/server';
import { createFakeSupabase, type RecordedOp, type Result } from '@/lib/dnc/testing/fake-supabase';
import type { NormalizedWebhookEvent, WebhookAdapterOutput } from './adapters/types';

let results: Record<string, Result>;
let fake: ReturnType<typeof createFakeSupabase>;
const pipeline = vi.fn();

vi.mock('@/lib/supabase/server', () => ({ createServiceClient: () => fake.client }));
vi.mock('@/lib/providers/resolve-keys', () => ({
    resolveProviderApiKeys: async () => ({ source: {} }),
    getProviderKey: () => 'key_test',
}));
vi.mock('@/lib/webhooks/post-process', () => ({ runPostProcessingPipeline: pipeline, processCallAnalyzed: vi.fn() }));
vi.mock('@/lib/realtime/broadcast', () => ({ broadcastTranscriptUpdate: async () => {} }));
vi.mock('@vercel/functions', () => ({ waitUntil: vi.fn() }));

const { handleWebhookEvent } = await import('./handler');
const { parseRetellWebhook } = await import('./adapters/retell');
const { parseVapiWebhook } = await import('./adapters/vapi');

const failed: Result = { error: { code: '57014' } };

function run(event: Partial<NormalizedWebhookEvent> = {}) {
    return handleWebhookEvent({
        event: {
            externalCallId: 'call_1', externalAgentId: 'ext_1', provider: 'retell',
            eventType: 'call_ended', dedupKey: 'retell:call_1:call_ended', status: 'completed',
            ...event,
        },
        verifySignature: () => true,
    });
}

/** Run an adapter's parsed output past signature verification. */
const deliver = (output: WebhookAdapterOutput) => handleWebhookEvent({ ...output, verifySignature: () => true });
const retell = (event: string) => deliver(parseRetellWebhook(JSON.stringify({
    event,
    call: {
        call_id: 'call_1', agent_id: 'ext_1', call_status: 'ongoing', start_timestamp: 1000,
        call_analysis: { call_summary: 'Booked' },
    },
}), new Headers()));

const released = () => fake.on('webhook_events', 'delete').length;
const method = (ops: RecordedOp[], name: string) => ops.some((o) => o.method === name);

beforeEach(() => {
    pipeline.mockReset();
    results = {};
    fake = createFakeSupabase((table, ops) => {
        const op = ['insert', 'upsert', 'update', 'delete'].find((m) => method(ops, m)) ?? 'select';
        const result = results[`${table}.${op}`];
        if (result) return result;
        if (table === 'agents') {
            return { data: { id: 'agent-1', name: 'A', client_id: null, agency_id: 'agency-1', webhook_url: null } };
        }
        return {};
    });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'info').mockImplementation(() => {});
});

describe('webhook failure handling', () => {
    it('treats a duplicate dedup insert as done', async () => {
        results['webhook_events.insert'] = { error: { code: '23505' } };
        expect((await run()).status).toBe(200);
        expect(fake.on('calls')).toHaveLength(0);
    });

    it('returns 500 on any other dedup error, without deleting a row it did not insert', async () => {
        results['webhook_events.insert'] = failed;
        expect((await run()).status).toBe(500);
        expect(fake.on('calls')).toHaveLength(0);
        expect(released()).toBe(0);
    });

    it('returns 500 and releases the event when the call cannot be saved', async () => {
        results['calls.upsert'] = failed;
        expect((await run()).status).toBe(500);
        expect(released()).toBe(1);
        expect(pipeline).not.toHaveBeenCalled();
    });

    it('returns 500 and releases the event when something throws before the save', async () => {
        results['calls.select'] = failed; // metadata merge
        expect((await run({ metadata: { a: 1 } })).status).toBe(500);
        expect(released()).toBe(1);
        expect(fake.on('calls', 'upsert')).toHaveLength(0);
    });

    it('returns 500 when the agent lookup fails', async () => {
        results['agents.select'] = failed;
        expect((await run()).status).toBe(500);
    });

    it('keeps the event and returns 200 when post-processing throws after the save', async () => {
        pipeline.mockImplementation(() => { throw new Error('boom'); });
        expect((await run()).status).toBe(200);
        expect(released()).toBe(0);
    });

    it('releases the event when a custom handler throws', async () => {
        const res = await run({ customHandler: async () => { throw new Error('boom'); } });
        expect(res.status).toBe(500);
        expect(released()).toBe(1);
    });

    it('keeps the event when a custom handler succeeds', async () => {
        const res = await run({ customHandler: async () => NextResponse.json({ received: true }) });
        expect(res.status).toBe(200);
        expect(released()).toBe(0);
    });

    it.each([
        ['call_analyzed', 'calls.update'],
        ['transfer_started', 'calls.update'],
        ['transfer_started', 'calls.select'],
    ])('retries a Retell %s whose %s fails', async (event, key) => {
        results[key] = failed;
        expect((await retell(event)).status).toBe(500);
        expect(released()).toBe(1);
    });

    it('does not report a failed Retell transcript save as success', async () => {
        results['calls.update'] = failed;
        const res = await deliver(parseRetellWebhook(JSON.stringify({
            event: 'transcript_updated',
            call: { call_id: 'call_1', agent_id: 'ext_1', start_timestamp: 1000, transcript: 'Agent: Hi' },
        }), new Headers()));
        expect(res.status).toBe(500);
    });

    it('does not report a failed Vapi transcript save as success', async () => {
        results['calls.upsert'] = failed;
        const client = fake.client as unknown as { rpc: unknown };
        client.rpc = async () => ({ data: null, error: { code: '42883' } });
        const res = await deliver(parseVapiWebhook(JSON.stringify({
            message: {
                type: 'transcript', transcriptType: 'final', role: 'user', transcript: 'Hi',
                call: { id: 'call_1', assistantId: 'ext_1' },
            },
        }), new Headers()));
        expect(res.status).toBe(500);
    });
});
