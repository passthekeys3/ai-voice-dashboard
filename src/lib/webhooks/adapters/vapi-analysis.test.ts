import { describe, it, expect, vi, beforeEach } from 'vitest';

const upsert = vi.fn(async (_row: Record<string, unknown>) => ({ error: null }));
const insertEvent = vi.fn(async () => ({ error: null }));
const processCallAnalyzed = vi.fn(async () => {});

vi.mock('@/lib/supabase/server', () => ({
    createServiceClient: () => ({
        from: (table: string) => {
            if (table === 'agents') {
                return { select: () => ({ eq: () => ({ eq: () => ({ single: async () => ({
                    data: { id: 'agent-1', name: 'Agent', client_id: null, agency_id: 'agency-1', webhook_url: null }, error: null }) }) }) }) };
            }
            if (table === 'webhook_events') return { insert: insertEvent };
            return { upsert, select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null }) }) }) };
        },
    }),
}));
vi.mock('@/lib/providers/resolve-keys', () => ({
    resolveProviderApiKeys: async () => ({ vapi_api_key: 'k', source: {} }),
    getProviderKey: () => 'k',
}));
vi.mock('@/lib/webhooks/post-process', () => ({ runPostProcessingPipeline: vi.fn(), processCallAnalyzed }));
vi.mock('@/lib/realtime/broadcast', () => ({ broadcastTranscriptUpdate: vi.fn(async () => {}) }));
vi.mock('@vercel/functions', () => ({ waitUntil: vi.fn() }));

const { handleWebhookEvent } = await import('../handler');
const { parseVapiWebhook } = await import('./vapi');

import crypto from 'crypto';
async function send(analysis: unknown, extra: Record<string, unknown> = {}) {
    const body = JSON.stringify({
        message: {
            type: 'end-of-call-report', endedReason: 'hangup', ...(analysis === undefined ? {} : { analysis }), ...extra,
            call: { id: 'call_1', assistantId: 'a1', type: 'inboundPhoneCall', status: 'ended',
                startedAt: '2026-01-01T00:00:00Z', endedAt: '2026-01-01T00:01:00Z', transcript: 'hello' },
        },
    });
    const sig = crypto.createHmac('sha256', 'k').update(body).digest('hex');
    return handleWebhookEvent(parseVapiWebhook(body, new Headers({ 'x-vapi-signature': sig })));
}

describe('Vapi end-of-call-report analysis', () => {
    beforeEach(() => { upsert.mockClear(); processCallAnalyzed.mockClear(); });

    it('maps analysis.structuredData to metadata.extracted and runs call_analyzed once', async () => {
        await send({ summary: 's', successEvaluation: 'true', structuredData: { name: ' Sam ', age: 4, nested: { a: 1 }, 'bad key': 'x' } });
        const row = upsert.mock.calls[0][0] as { metadata: Record<string, unknown>; summary: string };
        expect(row.metadata.extracted).toEqual({ name: 'Sam', age: 4 });
        expect(row.summary).toBe('s');
        expect(processCallAnalyzed).toHaveBeenCalledTimes(1);
    });

    it('missing analysis: no extracted, no analysis workflows, no crash', async () => {
        const res = await send(undefined);
        expect(res.status).toBe(200);
        expect(upsert.mock.calls[0][0].metadata).not.toHaveProperty('extracted');
        expect(processCallAnalyzed).not.toHaveBeenCalled();
    });

    it('non-object structuredData yields no extracted', async () => {
        const res = await send({ summary: 's', structuredData: 'oops' });
        expect(res.status).toBe(200);
        expect(upsert.mock.calls[0][0].metadata).not.toHaveProperty('extracted');
    });
});
